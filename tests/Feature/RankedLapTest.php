<?php

use App\Models\Circuit;
use App\Models\CircuitPublication;
use App\Models\RankedLap;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Process;

use function Pest\Laravel\actingAs;
use function Pest\Laravel\deleteJson;
use function Pest\Laravel\get;
use function Pest\Laravel\getJson;
use function Pest\Laravel\postJson;
use function Pest\Laravel\putJson;
use function Pest\Laravel\travel;

uses(RefreshDatabase::class);

beforeEach(function () {
    $this->withoutVite();
    $this->freezeSecond();
    $this->creator = User::factory()->create(['name' => 'Creator']);
    $this->driver = User::factory()->create(['name' => 'Ada']);
    $this->publication = publishedCircuit($this->creator);
    actingAs($this->driver);
});

function lapFixture(): array
{
    return json_decode(file_get_contents(__DIR__.'/../fixtures/lap.json'), true);
}

function publishedCircuit(User $creator): CircuitPublication
{
    actingAs($creator);

    $id = postJson(route('circuits.store'), ['driver' => $creator->id, 'track' => lapFixture()['track']])->assertCreated()->json('circuit.id');

    republish(Circuit::findOrFail($id), 1);

    return CircuitPublication::sole();
}

function republish(Circuit $circuit, int $revision): void
{
    actingAs($circuit->user);

    postJson(route('publications.store', $circuit), [
        'driver' => $circuit->user_id,
        'revision' => $revision,
        'replay' => lapFixture()['replay'],
    ])->assertCreated();
}

function changeCircuit(Circuit $circuit, array $changes): void
{
    actingAs($circuit->user);

    putJson(route('circuits.update', $circuit), [
        'driver' => $circuit->user_id,
        'revision' => $circuit->revision,
        'track' => [...lapFixture()['track'], ...$changes],
    ])->assertOk();
}

function submitLap(User $driver, CircuitPublication $publication, array $changes = [])
{
    actingAs($driver);

    return postJson(route('rankedLaps.store', $publication), [
        'driver' => $driver->id,
        'revision' => $publication->revision,
        'replay' => lapFixture()['replay'],
        ...$changes,
    ]);
}

/** Standing still first gives a real lap that is slower by exactly that many ticks. */
function lateStart(int $ticks): string
{
    return "{$ticks},0,0,0,0;".lapFixture()['replay'];
}

function replayTicks(string $replay): int
{
    return array_sum(array_map(fn (string $run) => (int) $run, explode(';', $replay)));
}

/** Replaces the simulation with one that finishes every replay, after running whatever happens meanwhile. */
function fakeVerifier(?Closure $meanwhile = null): void
{
    Process::fake(function ($process) use ($meanwhile) {
        $ticks = replayTicks(json_decode($process->input, true)['replay']);

        $meanwhile?->__invoke();

        return Process::result(json_encode(['status' => 'finished', 'ticks' => $ticks, 'seconds' => $ticks / 120]));
    });
}

function driveTicks(User $driver, CircuitPublication $publication, int $ticks)
{
    return submitLap($driver, $publication, ['replay' => "{$ticks},0,0,0,0"]);
}

function standingsOf(CircuitPublication $publication): array
{
    return getJson(route('rankedLaps.index', $publication))->assertOk()->json();
}

it('ranks a lap with the ticks the server counted, whatever the client claims', function () {
    $ticks = replayTicks(lapFixture()['replay']);

    submitLap($this->driver, $this->publication, ['ticks' => 1, 'seconds' => 0.1, 'track' => ['points' => []]])
        ->assertCreated()
        ->assertExactJson([
            'revision' => 1,
            'laps' => [['rank' => 1, 'driver' => 'Ada', 'ticks' => $ticks, 'current' => true]],
            'own' => ['rank' => 1, 'driver' => 'Ada', 'ticks' => $ticks, 'current' => true],
        ]);

    expect(RankedLap::sole()->user_id)->toBe($this->driver->id);
});

it('lets a guest read the standings without ids or email addresses', function () {
    fakeVerifier();
    driveTicks($this->driver, $this->publication, 500)->assertCreated();
    auth()->logout();

    getJson(route('rankedLaps.index', $this->publication))->assertOk()->assertExactJson([
        'revision' => 1,
        'laps' => [['rank' => 1, 'driver' => 'Ada', 'ticks' => 500, 'current' => false]],
        'own' => null,
    ]);
});

it('refuses a guest who submits a lap', function () {
    Process::fake();
    auth()->logout();

    postJson(route('rankedLaps.store', $this->publication), ['revision' => 1, 'replay' => lapFixture()['replay']])
        ->assertUnauthorized();

    expect(RankedLap::count())->toBe(0);
    Process::assertNothingRan();
});

it('refuses a lap from a game that is still open for another driver', function () {
    Process::fake();

    submitLap($this->driver, $this->publication, ['driver' => $this->creator->id])->assertForbidden();

    Process::assertNothingRan();
});

it('keeps the faster time and date when a real slower lap follows', function () {
    submitLap($this->driver, $this->publication)->assertCreated();
    $first = RankedLap::sole();

    travel(1)->hours();

    submitLap($this->driver, $this->publication, ['replay' => lateStart(120)])->assertOk();

    expect(RankedLap::sole())
        ->ticks->toBe($first->ticks)
        ->achieved_at->toEqual($first->achieved_at);
});

it('replaces the time and date when a real faster lap follows', function () {
    submitLap($this->driver, $this->publication, ['replay' => lateStart(120)])->assertCreated();
    $first = RankedLap::sole();

    travel(1)->hours();

    submitLap($this->driver, $this->publication)->assertOk();

    expect(RankedLap::sole())
        ->ticks->toBe($first->ticks - 120)
        ->achieved_at->toEqual($first->achieved_at->addHour());
});

it('keeps the first achievement date when the same time is submitted again', function () {
    fakeVerifier();
    driveTicks($this->driver, $this->publication, 500)->assertCreated();
    $first = RankedLap::sole();

    travel(1)->hours();

    driveTicks($this->driver, $this->publication, 500)->assertOk();

    expect(RankedLap::sole()->achieved_at)->toEqual($first->achieved_at);
});

it('keeps the faster lap when it arrives while a slower one is being checked', function () {
    fakeVerifier(function () {
        $this->publication->rankedLaps()->create(['revision' => 1, 'user_id' => $this->driver->id, 'ticks' => 400, 'achieved_at' => now()]);
    });

    driveTicks($this->driver, $this->publication, 500)->assertOk()->assertJsonPath('own.ticks', 400);

    expect(RankedLap::sole()->ticks)->toBe(400);
});

it('orders equal times by achievement time and then by id', function () {
    fakeVerifier();
    [$late, $early, $alsoEarly] = User::factory(3)->sequence(['name' => 'Late'], ['name' => 'Early'], ['name' => 'Also early'])->create();

    travel(1)->minutes();
    driveTicks($late, $this->publication, 500);
    travel(-2)->minutes();
    driveTicks($early, $this->publication, 500);
    driveTicks($alsoEarly, $this->publication, 500);

    expect(array_column(standingsOf($this->publication)['laps'], 'driver'))->toBe(['Early', 'Also early', 'Late']);

    actingAs($late);

    expect(standingsOf($this->publication)['own']['rank'])->toBe(3);
});

it('shows ten drivers and the rank of a driver below them', function () {
    foreach (range(1, 11) as $place) {
        $this->publication->rankedLaps()->create(['revision' => 1, 'user_id' => User::factory()->create()->id, 'ticks' => $place * 10, 'achieved_at' => now()]);
    }

    fakeVerifier();
    driveTicks($this->driver, $this->publication, 900)->assertCreated();

    $standings = standingsOf($this->publication);

    expect($standings['laps'])->toHaveCount(10)
        ->and(array_column($standings['laps'], 'current'))->not->toContain(true)
        ->and($standings['own'])->toBe(['rank' => 12, 'driver' => 'Ada', 'ticks' => 900, 'current' => true]);
});

it('refuses a lap that does not finish on the published snapshot', function (string $replay) {
    submitLap($this->driver, $this->publication, ['replay' => $replay])->assertUnprocessable();

    expect(RankedLap::count())->toBe(0);
})->with([
    'cut short' => fn () => implode(';', array_slice(explode(';', lapFixture()['replay']), 0, 40)),
    'driven straight past the gates' => '7200,0,100,0,0',
    'recovered on the way' => fn () => '1,0,0,0,4;'.lapFixture()['replay'],
]);

it('refuses a replay that is too large or malformed before starting a process', function (mixed $replay) {
    Process::fake();

    submitLap($this->driver, $this->publication, ['replay' => $replay])->assertUnprocessable();

    Process::assertNothingRan();
})->with([
    'nothing' => '',
    'no replay' => 'fast',
    'a list' => [['1,0,0,0,0']],
    'more than ten minutes' => '72001,0,0,0,0',
    'more bytes than allowed' => fn () => str_repeat('1,0,0,0,0;', 150_001).'1,0,0,0,0',
]);

it('refuses a lap for another revision before starting a process', function () {
    Process::fake();

    submitLap($this->driver, $this->publication, ['revision' => 2])->assertConflict();

    Process::assertNothingRan();
});

it('refuses a lap when the circuit is republished while it is checked', function (bool $changed) {
    $circuit = $this->publication->circuit;
    $isRepublished = false;

    fakeVerifier(function () use ($circuit, $changed, &$isRepublished) {
        if ($isRepublished) {
            return;
        }

        $isRepublished = true;

        if ($changed) {
            changeCircuit($circuit, ['width' => 16]);
        }

        CircuitPublication::sole()->snapshot()->associate(Circuit::create([
            ...$circuit->only(Circuit::$settings),
            'revision' => $circuit->refresh()->revision,
        ]))->fill(['revision' => $circuit->revision])->save();

        actingAs($this->driver);
    });

    driveTicks($this->driver, $this->publication, 500)->assertConflict();

    expect(RankedLap::count())->toBe(0);
})->with(['changed' => true, 'unchanged' => false]);

it('refuses a lap when the circuit is unpublished while it is checked', function () {
    fakeVerifier(function () {
        actingAs($this->creator);
        deleteJson(route('publications.destroy', $this->publication))->assertOk();
        actingAs($this->driver);
    });

    driveTicks($this->driver, $this->publication, 500)->assertConflict();

    expect(RankedLap::count())->toBe(0);
});

it('starts a separate board when a changed circuit is republished', function () {
    fakeVerifier();
    driveTicks($this->driver, $this->publication, 500)->assertCreated();

    changeCircuit($this->publication->circuit, ['width' => 16]);
    republish($this->publication->circuit->refresh(), 2);

    expect(standingsOf($this->publication->refresh()))->toBe(['revision' => 2, 'laps' => [], 'own' => null]);

    submitLap($this->driver, $this->publication, ['revision' => 1])->assertConflict();
});

it('keeps the board when an unchanged circuit is republished', function () {
    fakeVerifier();
    driveTicks($this->driver, $this->publication, 500)->assertCreated();

    republish($this->publication->circuit, 1);
    actingAs($this->driver);

    expect(standingsOf($this->publication->refresh())['own']['ticks'])->toBe(500);
});

it('removes the board when the circuit is unpublished', function () {
    fakeVerifier();
    driveTicks($this->driver, $this->publication, 500)->assertCreated();

    actingAs($this->creator);
    deleteJson(route('publications.destroy', $this->publication))->assertOk();

    expect(RankedLap::count())->toBe(0);
    getJson(route('rankedLaps.index', $this->publication))->assertNotFound();
    submitLap($this->driver, $this->publication)->assertNotFound();
});

it('limits how often a driver can submit', function () {
    fakeVerifier();

    foreach (range(1, 6) as $attempt) {
        driveTicks($this->driver, $this->publication, 500)->assertSuccessful();
    }

    driveTicks($this->driver, $this->publication, 500)->assertTooManyRequests();
});

it('tells the shared page where its standings are', function () {
    $content = get(route('publications.show', $this->publication))->assertOk()->viewData('publication');

    expect($content)->toMatchArray([
        'revision' => 1,
        'standingsUrl' => route('rankedLaps.index', $this->publication),
        'rankUrl' => route('rankedLaps.store', $this->publication),
    ]);
});

it('awards circuit and verified lap badges to their respective players', function () {
    config(['services.launcher.url' => 'https://launcher.test']);
    Http::fake();
    fakeVerifier();
    $builder = User::factory()->create(['launcher_id' => 'builder', 'launcher_token' => 'creator-token']);
    $this->driver->forceFill(['launcher_id' => 'racer', 'launcher_token' => 'driver-token'])->save();
    actingAs($builder);
    $id = postJson(route('circuits.store'), ['driver' => $builder->id, 'track' => lapFixture()['track']])
        ->assertCreated()->json('circuit.id');
    Http::assertSentCount(1);
    republish(Circuit::findOrFail($id), 1);
    Http::assertSentCount(2);
    driveTicks($this->driver, $this->publication, 500)->assertCreated();

    Http::assertSentCount(3);
    foreach (['track-designer' => 'creator', 'open-for-racing' => 'creator', 'on-the-board' => 'driver'] as $badge => $owner) {
        Http::assertSent(fn ($request) => $request->url() === "https://launcher.test/api/badges/{$badge}"
            && $request->hasHeader('Authorization', "Bearer {$owner}-token"));
    }
});
