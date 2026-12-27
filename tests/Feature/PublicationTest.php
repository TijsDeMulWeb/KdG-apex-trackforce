<?php

use App\Models\Circuit;
use App\Models\CircuitPoint;
use App\Models\CircuitPublication;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Process;

use function Pest\Laravel\actingAs;
use function Pest\Laravel\deleteJson;
use function Pest\Laravel\get;
use function Pest\Laravel\getJson;
use function Pest\Laravel\postJson;
use function Pest\Laravel\putJson;

uses(RefreshDatabase::class);

beforeEach(function () {
    $this->withoutVite();
    $this->user = User::factory()->create();
    actingAs($this->user);
});

function recordedLap(): array
{
    return json_decode(file_get_contents(__DIR__.'/../fixtures/lap.json'), true);
}

function lapCircuit(User $user, array $changes = []): Circuit
{
    $track = [...recordedLap()['track'], ...$changes];

    $id = postJson(route('circuits.store'), ['driver' => $user->id, 'track' => $track])->assertCreated()->json('circuit.id');

    return Circuit::findOrFail($id);
}

function publishLap(User $user, Circuit $circuit, array $changes = [])
{
    return postJson(route('publications.store', $circuit), [
        'driver' => $user->id,
        'revision' => 1,
        'replay' => recordedLap()['replay'],
        ...$changes,
    ]);
}

function changeDraft(User $user, Circuit $circuit, int $revision, array $changes): void
{
    putJson(route('circuits.update', $circuit), [
        'driver' => $user->id,
        'revision' => $revision,
        'track' => [...recordedLap()['track'], ...$changes],
    ])->assertOk();
}

function sharedTrack(string $url): array
{
    return json_decode(json_encode(get($url)->assertOk()->viewData('publication')), true)['track'];
}

function asGuest(): void
{
    auth()->logout();
}

it('publishes the tested revision for guests after a lap driven in the browser', function () {
    $circuit = lapCircuit($this->user);

    $publication = publishLap($this->user, $circuit, ['seconds' => 1.5, 'track' => []])->assertCreated()->json('publication');

    $shown = floor($publication['seconds'] * 1000) / 1000;
    $clock = sprintf('%02d:%06.3f', intdiv((int) $shown, 60), fmod($shown, 60));

    expect($clock)->toBe(recordedLap()['clock'])
        ->and(getJson(route('circuits.index'))->json('publications'))->toBe([$publication])
        ->and(getJson(route('circuits.index'))->json('circuits'))->toHaveCount(1);

    asGuest();

    expect(sharedTrack($publication['url']))->toBe(recordedLap()['track']);
    get($publication['url'])->assertSee('id="publication"', false)->assertDontSee($this->user->email);
});

it('refuses a lap that does not finish on the stored circuit', function (array $changes) {
    $circuit = lapCircuit($this->user, $changes);

    publishLap($this->user, $circuit)
        ->assertUnprocessable()
        ->assertJsonPath('message', 'The lap did not reach the finish on the saved circuit.');

    expect(CircuitPublication::count())->toBe(0)->and(Circuit::count())->toBe(1);
})->with([
    'blocked' => [fn () => ['props' => [[...array_intersect_key(recordedLap()['track']['points'][1], ['x' => 1, 'z' => 1, 'h' => 1]), 'kind' => 'building', 'yaw' => 0, 'scale' => 3]]]],
    'another surface' => [['surface' => 'gravel']],
]);

it('refuses an incomplete, recovered or padded lap', function (Closure $replay, string $message) {
    publishLap($this->user, lapCircuit($this->user), ['replay' => $replay(recordedLap()['replay'])])
        ->assertUnprocessable()
        ->assertJsonPath('message', $message);

    expect(CircuitPublication::count())->toBe(0);
})->with([
    'incomplete' => [fn (string $replay) => substr($replay, 0, strrpos($replay, ';')), 'The lap did not reach the finish on the saved circuit.'],
    'recovered' => [fn (string $replay) => "1,0,0,0,4;{$replay}", 'The car was put back on the road. Drive the whole lap without recovering.'],
    'padded' => [fn (string $replay) => "{$replay};5,0,0,0,0", 'The recorded lap does not match the saved circuit.'],
]);

it('refuses malformed and oversized input before starting a process', function (mixed $replay) {
    Process::fake();

    publishLap($this->user, lapCircuit($this->user), ['replay' => $replay])
        ->assertUnprocessable()
        ->assertJsonValidationErrors('replay');

    Process::assertNothingRan();
})->with([
    'missing' => [null],
    'array' => [[[1, 0, 0, 0, 0]]],
    'text' => ['fast'],
    'out of range' => ['5,0,101,0,0'],
    'no ticks' => ['0,0,0,0,0'],
    'over ten minutes' => ['72000,0,100,0,0;1,0,100,0,0'],
    'too large' => [fn () => str_repeat('1,0,0,0,0;', 150_000).'1,0,0,0,0'],
]);

it('refuses a stale revision without starting a process', function () {
    $circuit = lapCircuit($this->user);
    changeDraft($this->user, $circuit, 1, ['name' => 'Newer']);
    Process::fake();

    publishLap($this->user, $circuit)->assertConflict();

    Process::assertNothingRan();
});

it('refuses a circuit that changes while the lap is being checked', function () {
    $circuit = lapCircuit($this->user);

    Process::fake(function () use ($circuit) {
        Circuit::whereKey($circuit->id)->update(['revision' => 2]);

        return Process::result(json_encode(['status' => 'finished', 'ticks' => 5, 'seconds' => 60.5]));
    });

    publishLap($this->user, $circuit, ['replay' => '5,0,100,0,0'])->assertConflict();

    expect(CircuitPublication::count())->toBe(0)->and(Circuit::count())->toBe(1);
});

it('fails closed when the verifier gives no usable verdict', function (Closure $result) {
    $circuit = lapCircuit($this->user);
    Process::fake(fn () => $result());

    publishLap($this->user, $circuit, ['replay' => '5,0,100,0,0'])->assertServiceUnavailable();

    expect(CircuitPublication::count())->toBe(0);
})->with([
    'crash' => [fn () => Process::result('{"status":"finished","ticks":5,"seconds":60.5}', exitCode: 1)],
    'no output' => [fn () => Process::result('')],
    'malformed output' => [fn () => Process::result('{"status":')],
    'plain value' => [fn () => Process::result('true')],
    'unknown status' => [fn () => Process::result('{"status":"fine","ticks":5,"seconds":60.5}')],
    'other lap' => [fn () => Process::result('{"status":"finished","ticks":6,"seconds":60.5}')],
    'no time' => [fn () => Process::result('{"status":"finished","ticks":5,"seconds":null}')],
    'timeout' => [fn () => throw new RuntimeException('timed out')],
]);

it('fails closed on a real timeout and a missing Node binary', function (array $config) {
    $circuit = lapCircuit($this->user);
    config($config);

    publishLap($this->user, $circuit)->assertServiceUnavailable();

    expect(CircuitPublication::count())->toBe(0);
})->with([
    'missing binary' => [['services.lap_verifier.node' => '/nowhere/node']],
    'hanging process' => [fn () => tap(['services.lap_verifier.timeout' => 1, 'services.lap_verifier.node' => sys_get_temp_dir().'/apex-hang.sh'], function (array $config) {
        file_put_contents($config['services.lap_verifier.node'], "#!/bin/sh\nexec sleep 5\n");
        chmod($config['services.lap_verifier.node'], 0755);
    })],
]);

it('passes the lap over standard input only', function () {
    $circuit = lapCircuit($this->user);
    Process::fake(['*' => Process::result('{"status":"finished","ticks":5,"seconds":60.5}')]);

    publishLap($this->user, $circuit, ['replay' => '5,0,100,0,0'])->assertCreated();

    Process::assertRan(fn ($process) => $process->command === [config('services.lap_verifier.node'), base_path('build/verifyLap.mjs')]
        && json_decode($process->input, true)['replay'] === '5,0,100,0,0');
});

it('keeps guests and other accounts from publishing and unpublishing', function () {
    $circuit = lapCircuit($this->user);
    $token = publishLap($this->user, $circuit)->assertCreated()->json('publication.token');
    $other = User::factory()->create();

    actingAs($other);
    publishLap($other, $circuit)->assertForbidden();
    publishLap($this->user, $circuit)->assertForbidden();
    deleteJson(route('publications.destroy', $token))->assertForbidden();
    getJson(route('circuits.index'))->assertJsonPath('publications', []);

    asGuest();
    publishLap($this->user, $circuit)->assertUnauthorized();
    deleteJson(route('publications.destroy', $token))->assertUnauthorized();

    expect(CircuitPublication::count())->toBe(1);
});

it('gives nobody access to the published copy as a circuit', function () {
    $circuit = lapCircuit($this->user);
    publishLap($this->user, $circuit)->assertCreated();
    $snapshot = CircuitPublication::sole()->snapshot;

    getJson(route('circuits.show', $snapshot))->assertForbidden();
    deleteJson(route('circuits.destroy', $snapshot))->assertForbidden();
    publishLap($this->user, $snapshot)->assertForbidden();
});

it('keeps draft changes private until the next verified lap', function () {
    $circuit = lapCircuit($this->user);
    $first = publishLap($this->user, $circuit)->assertCreated()->json('publication');

    changeDraft($this->user, $circuit, 1, ['name' => 'Second', 'hour' => 9.5]);
    expect(sharedTrack($first['url']))->toBe(recordedLap()['track']);

    publishLap($this->user, $circuit, ['revision' => 2, 'replay' => '5,0,100,0,0'])->assertUnprocessable();
    expect(sharedTrack($first['url']))->toBe(recordedLap()['track']);

    $second = publishLap($this->user, $circuit, ['revision' => 2])->assertCreated()->json('publication');

    expect($second['url'])->toBe($first['url'])
        ->and($second['revision'])->toBe(2)
        ->and(sharedTrack($first['url'])['name'])->toBe('Second')
        ->and(Circuit::count())->toBe(2);
});

it('keeps the link when the draft is deleted and lets the owner unpublish it', function () {
    $circuit = lapCircuit($this->user);
    $publication = publishLap($this->user, $circuit)->assertCreated()->json('publication');

    deleteJson(route('circuits.destroy', $circuit))->assertOk();

    expect(sharedTrack($publication['url']))->toBe(recordedLap()['track']);
    getJson(route('circuits.index'))->assertJsonPath('publications.0.circuit', null);

    deleteJson(route('publications.destroy', $publication['token']))->assertOk();

    expect(Circuit::count())->toBe(0)->and(CircuitPoint::count())->toBe(0);
});

it('disables the link on unpublish and leaves the draft editable', function () {
    $circuit = lapCircuit($this->user);
    $publication = publishLap($this->user, $circuit)->assertCreated()->json('publication');

    deleteJson(route('publications.destroy', $publication['token']))
        ->assertOk()
        ->assertExactJson(['driver' => $this->user->id]);

    get($publication['url'])->assertNotFound();
    changeDraft($this->user, $circuit, 1, ['name' => 'Still mine']);

    expect(Circuit::sole()->name)->toBe('Still mine');
});

it('limits how often laps are checked', function () {
    $circuit = lapCircuit($this->user);

    foreach (range(1, 6) as $attempt) {
        publishLap($this->user, $circuit, ['replay' => 'x'])->assertUnprocessable();
    }

    publishLap($this->user, $circuit)->assertTooManyRequests();
});
