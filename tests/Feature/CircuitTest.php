<?php

use App\Models\Circuit;
use App\Models\CircuitPoint;
use App\Models\CircuitProp;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;

use function Pest\Laravel\actingAs;
use function Pest\Laravel\deleteJson;
use function Pest\Laravel\getJson;
use function Pest\Laravel\postJson;
use function Pest\Laravel\putJson;

uses(RefreshDatabase::class);

function fixtureTrack(string $base = 'stunts', array $overrides = []): array
{
    $fixtures = json_decode(file_get_contents(__DIR__.'/../fixtures/circuits.json'), true);

    return [...$fixtures['bases'][$base], ...$overrides];
}

function storeCircuit(User $user, array $track)
{
    return postJson(route('circuits.store'), ['driver' => $user->id, 'track' => $track]);
}

function updateCircuit(User $user, int $circuit, int $revision, array $track)
{
    return putJson(route('circuits.update', $circuit), [
        'driver' => $user->id,
        'revision' => $revision,
        'track' => $track,
    ]);
}

function savedCircuit(User $user, string $base = 'stunts'): int
{
    actingAs($user);

    return storeCircuit($user, fixtureTrack($base))->assertCreated()->json('circuit.id');
}

it('keeps guests away from circuits', function () {
    getJson(route('circuits.index'))->assertUnauthorized();
    postJson(route('circuits.store'), [])->assertUnauthorized();
    getJson(route('circuits.show', 1))->assertUnauthorized();
    putJson(route('circuits.update', 1), [])->assertUnauthorized();
    deleteJson(route('circuits.destroy', 1))->assertUnauthorized();
});

it('returns a circuit exactly as it was saved', function (string $base) {
    $user = User::factory()->create();
    $id = savedCircuit($user, $base);

    $circuit = getJson(route('circuits.show', $id))->assertOk()->json('circuit');

    expect($circuit['revision'])->toBe(1)
        ->and($circuit['track'])->toBe(fixtureTrack($base));
})->with(['square', 'loop', 'stunts', 'split', 'jump', 'summit', 'orbit']);

it('keeps point order, props, the start line and optional node settings', function () {
    $user = User::factory()->create();
    $id = savedCircuit($user);

    $circuit = Circuit::findOrFail($id);
    $track = fixtureTrack();

    expect($circuit->user_id)->toBe($user->id)
        ->and($circuit->start)->toBe(2)
        ->and($circuit->points()->count())->toBe(count($track['points']))
        ->and($circuit->points[2]->width)->toBe(16.0)
        ->and($circuit->points[2]->sharp)->toBeTrue()
        ->and($circuit->points[3]->width)->toBeNull()
        ->and($circuit->points[3]->sharp)->toBeNull()
        ->and($circuit->props()->where('kind', 'checkpoint')->count())->toBe(1);
});

it('keeps the name as it was typed', function () {
    $user = User::factory()->create();
    actingAs($user);

    storeCircuit($user, fixtureTrack('square', ['name' => ' <b>Fast</b> ']))
        ->assertCreated()
        ->assertJsonPath('circuit.track.name', ' <b>Fast</b> ');
});

it('lists only the circuits of the signed in driver', function () {
    [$alex, $sam] = User::factory()->count(2)->create();
    $mine = savedCircuit($alex, 'square');
    savedCircuit($sam, 'loop');

    actingAs($alex);

    getJson(route('circuits.index'))
        ->assertOk()
        ->assertExactJson([
            'driver' => $alex->id,
            'circuits' => [['id' => $mine, 'revision' => 1, 'name' => 'Square']],
            'publications' => [],
        ]);
});

it('replaces the circuit and its rows on update', function () {
    $user = User::factory()->create();
    $id = savedCircuit($user);

    updateCircuit($user, $id, 1, fixtureTrack('square'))
        ->assertOk()
        ->assertJsonPath('circuit.revision', 2);

    expect(getJson(route('circuits.show', $id))->json('circuit.track'))->toBe(fixtureTrack('square'))
        ->and(CircuitPoint::count())->toBe(4)
        ->and(CircuitProp::count())->toBe(1);
});

it('rejects a stale revision and sends the current circuit', function (int $revision) {
    $user = User::factory()->create();
    $id = savedCircuit($user, 'square');
    updateCircuit($user, $id, 1, fixtureTrack('square', ['name' => 'Newer']))->assertOk();

    updateCircuit($user, $id, $revision, fixtureTrack('square', ['name' => 'Stale']))
        ->assertConflict()
        ->assertJsonPath('circuit.revision', 2)
        ->assertJsonPath('circuit.track.name', 'Newer');

    expect(Circuit::findOrFail($id)->name)->toBe('Newer');
})->with(['stale' => 1, 'ahead' => 7]);

it('keeps another account away from a circuit', function () {
    [$alex, $sam] = User::factory()->count(2)->create();
    $id = savedCircuit($alex, 'square');

    actingAs($sam);

    getJson(route('circuits.index'))->assertOk()->assertJsonPath('circuits', []);
    getJson(route('circuits.show', $id))->assertForbidden();
    updateCircuit($sam, $id, 1, fixtureTrack('square', ['name' => 'Taken']))->assertForbidden();
    updateCircuit($alex, $id, 1, fixtureTrack('square', ['name' => 'Taken']))->assertForbidden();
    deleteJson(route('circuits.destroy', $id))->assertForbidden();

    expect(Circuit::sole()->only(['name', 'revision', 'user_id']))
        ->toBe(['name' => 'Square', 'revision' => 1, 'user_id' => $alex->id]);
});

it('rejects a late write meant for another account', function () {
    [$alex, $sam] = User::factory()->count(2)->create();
    $id = savedCircuit($sam, 'square');

    storeCircuit($alex, fixtureTrack('square'))->assertForbidden();
    updateCircuit($alex, $id, 1, fixtureTrack('square'))->assertForbidden();
    postJson(route('circuits.store'), ['track' => fixtureTrack('square')])->assertForbidden();

    expect(Circuit::count())->toBe(1);
});

it('rejects an invalid circuit and keeps the stored one', function (array $payload, string $field) {
    $user = User::factory()->create();
    $id = savedCircuit($user, 'square');

    putJson(route('circuits.update', $id), ['driver' => $user->id, 'revision' => 1, ...$payload])
        ->assertUnprocessable()
        ->assertJsonValidationErrors($field);

    expect(getJson(route('circuits.show', $id))->json('circuit'))
        ->toBe(['id' => $id, 'revision' => 1, 'track' => fixtureTrack('square')]);
})->with([
    'no track' => [[], 'track'],
    'track as text' => [['track' => 'square'], 'track'],
    'revision as text' => [fn () => ['revision' => '1', 'track' => fixtureTrack('square')], 'revision'],
    'no revision' => [fn () => ['revision' => null, 'track' => fixtureTrack('square')], 'revision'],
    'too few nodes' => [fn () => ['track' => fixtureTrack('square', ['points' => []])], 'track'],
    'unknown biome' => [fn () => ['track' => fixtureTrack('square', ['biome' => 'moon'])], 'track'],
]);

it('explains why a circuit is rejected in the words of the game', function () {
    $user = User::factory()->create();
    actingAs($user);

    storeCircuit($user, fixtureTrack('square', ['width' => 30]))
        ->assertUnprocessable()
        ->assertJsonPath('errors.track.0', 'Check track settings and the start node.');

    expect(Circuit::count())->toBe(0);
});

it('keeps the old circuit when a write fails halfway', function () {
    $user = User::factory()->create();
    $id = savedCircuit($user, 'square');

    CircuitProp::creating(fn () => throw new RuntimeException('disk full'));

    updateCircuit($user, $id, 1, fixtureTrack())->assertServerError();

    expect(getJson(route('circuits.show', $id))->json('circuit'))
        ->toBe(['id' => $id, 'revision' => 1, 'track' => fixtureTrack('square')]);
});

it('deletes a circuit together with its rows', function () {
    $user = User::factory()->create();
    $id = savedCircuit($user);

    deleteJson(route('circuits.destroy', $id))->assertOk()->assertExactJson(['driver' => $user->id]);

    expect(Circuit::count())->toBe(0)
        ->and(CircuitPoint::count())->toBe(0)
        ->and(CircuitProp::count())->toBe(0);
    getJson(route('circuits.show', $id))->assertNotFound();
});

it('hands the game the circuit routes', function () {
    $user = User::factory()->create();
    actingAs($user);

    $this->withoutVite()
        ->get(route('game.index'))
        ->assertSee('data-circuits-url="'.route('circuits.index').'"', false)
        ->assertSee('data-circuit-url="'.route('circuits.show', ['circuit' => '__id__']).'"', false);
});
