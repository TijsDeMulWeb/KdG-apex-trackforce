<?php

use App\Models\DriverProfile;
use App\Models\PersonalBest;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Http;

use function Pest\Laravel\actingAs;
use function Pest\Laravel\getJson;
use function Pest\Laravel\putJson;

uses(RefreshDatabase::class);

function garageCar(array $overrides = []): array
{
    return array_replace_recursive([
        'paint' => 0,
        'rim' => 0,
        'parts' => array_fill_keys(['engine', 'turbo', 'tires', 'gearbox', 'brakes', 'suspension', 'nitro'], 0),
        'damage' => array_fill_keys([
            'body', 'engine', 'tires', 'suspension', 'front', 'rear', 'left', 'right',
            'tireFL', 'tireFR', 'tireRL', 'tireRR', 'springFL', 'springFR', 'springRL', 'springRR',
        ], 0),
    ], $overrides);
}

function progress(array $overrides = []): array
{
    return [
        'credits' => 7000,
        'xp' => 750,
        'car' => 1,
        'cars' => [
            garageCar(['paint' => 4, 'rim' => 2, 'parts' => ['engine' => 1]]),
            garageCar(['damage' => ['body' => 0.300001, 'springRR' => 1]]),
            garageCar(),
        ],
        'career' => [1, 3, 0, 0, 0],
        'bests' => [
            ['track' => ' Bay_-2147483648', 'time' => 61.123457],
            ['track' => 'Summit Park_123', 'time' => 58.5],
        ],
        ...$overrides,
    ];
}

function write(User $user, int $revision, array $progress)
{
    return putJson(route('driverProfile.update'), [
        'driver' => $user->id,
        'revision' => $revision,
        'progress' => $progress,
    ]);
}

function stored(User $user): array
{
    actingAs($user);

    return getJson(route('driverProfile.show'))->assertOk()->json();
}

it('keeps guests away from cloud saves', function () {
    getJson(route('driverProfile.show'))->assertUnauthorized();
    putJson(route('driverProfile.update'), [])->assertUnauthorized();
});

it('reports an empty cloud save for a new account', function () {
    $user = User::factory()->create();

    expect(stored($user))->toBe(['driver' => $user->id, 'revision' => 0, 'progress' => null]);
    expect(DriverProfile::count())->toBe(0);
});

it('returns the progress exactly as it was saved', function () {
    $user = User::factory()->create();

    actingAs($user);
    write($user, 0, progress())->assertOk()->assertExactJson(['driver' => $user->id, 'revision' => 1]);

    $state = stored($user);

    expect($state['revision'])->toBe(1)
        ->and($state['progress'])->toEqual(progress())
        ->and($state['progress']['cars'][1]['damage']['body'])->toBe(0.300001)
        ->and($state['progress']['bests'][0]['time'])->toBe(61.123457);
});

it('replaces the previous save', function () {
    $user = User::factory()->create();
    actingAs($user);

    write($user, 0, progress())->assertOk();
    write($user, 1, progress(['credits' => 10, 'career' => [0, 0, 0, 0, 0], 'bests' => []]))
        ->assertOk()
        ->assertJsonPath('revision', 2);

    $profile = DriverProfile::whereBelongsTo($user)->sole();

    expect(stored($user)['progress'])->toEqual(progress(['credits' => 10, 'career' => [0, 0, 0, 0, 0], 'bests' => []]))
        ->and($profile->cars()->count())->toBe(3)
        ->and($profile->careerResults()->count())->toBe(0)
        ->and($profile->personalBests()->count())->toBe(0);
});

it('rejects a write based on another revision and sends the current save', function (int $revision) {
    $user = User::factory()->create();
    actingAs($user);
    write($user, 0, progress())->assertOk();
    write($user, 1, progress(['credits' => 500]))->assertOk();

    write($user, $revision, progress(['credits' => 999]))
        ->assertConflict()
        ->assertJsonPath('revision', 2)
        ->assertJsonPath('progress.credits', 500);

    expect(stored($user)['progress']['credits'])->toBe(500);
})->with(['first write again' => 0, 'stale' => 1, 'ahead' => 7]);

it('does not create a save from a write that expects one', function () {
    $user = User::factory()->create();
    actingAs($user);

    write($user, 3, progress())->assertConflict()->assertJsonPath('progress', null);

    expect(DriverProfile::count())->toBe(0);
});

it('keeps two accounts apart', function () {
    [$alex, $sam] = User::factory()->count(2)->create();

    actingAs($alex);
    write($alex, 0, progress())->assertOk();

    expect(stored($sam)['progress'])->toBeNull();

    write($sam, 0, progress(['credits' => 1]))->assertOk();

    expect(stored($alex)['progress']['credits'])->toBe(7000)
        ->and(stored($sam)['progress']['credits'])->toBe(1);
});

it('rejects a late write that belongs to another account', function () {
    [$alex, $sam] = User::factory()->count(2)->create();
    actingAs($sam);
    write($sam, 0, progress(['credits' => 1]))->assertOk();

    write($alex, 1, progress())->assertForbidden();
    putJson(route('driverProfile.update'), ['revision' => 1, 'progress' => progress()])->assertForbidden();

    expect(stored($sam)['progress']['credits'])->toBe(1)
        ->and(stored($alex)['progress'])->toBeNull();
});

it('lets only the owner view a profile', function () {
    [$alex, $sam] = User::factory()->count(2)->create();
    actingAs($alex);
    write($alex, 0, progress())->assertOk();

    $profile = DriverProfile::whereBelongsTo($alex)->sole();

    expect($alex->can('view', $profile))->toBeTrue()
        ->and($sam->can('view', $profile))->toBeFalse();
});

it('rejects invalid progress and keeps the stored save', function (Closure $change, string $error) {
    $user = User::factory()->create();
    actingAs($user);
    write($user, 0, progress())->assertOk();

    write($user, 1, $change(progress()))->assertUnprocessable()->assertJsonValidationErrors($error);

    expect(stored($user))->toMatchArray(['revision' => 1])
        ->and(stored($user)['progress'])->toEqual(progress());
})->with([
    'negative credits' => [fn (array $data) => [...$data, 'credits' => -1], 'progress.credits'],
    'credits as text' => [fn (array $data) => [...$data, 'credits' => '7000'], 'progress.credits'],
    'absurd experience' => [fn (array $data) => [...$data, 'xp' => 1_000_000_001], 'progress.xp'],
    'unknown selected car' => [fn (array $data) => [...$data, 'car' => 3], 'progress.car'],
    'missing car' => [fn (array $data) => [...$data, 'cars' => array_slice($data['cars'], 0, 2)], 'progress.cars'],
    'keyed cars' => [fn (array $data) => [...$data, 'cars' => ['a' => garageCar(), 'b' => garageCar(), 'c' => garageCar()]], 'progress.cars'],
    'unknown paint' => [fn (array $data) => array_replace_recursive($data, ['cars' => [['paint' => 8]]]), 'progress.cars.0.paint'],
    'unknown rim' => [fn (array $data) => array_replace_recursive($data, ['cars' => [['rim' => 4]]]), 'progress.cars.0.rim'],
    'upgrade past stage three' => [fn (array $data) => array_replace_recursive($data, ['cars' => [['parts' => ['nitro' => 4]]]]), 'progress.cars.0.parts.nitro'],
    'damage above total' => [fn (array $data) => array_replace_recursive($data, ['cars' => [['damage' => ['tireFL' => 1.1]]]]), 'progress.cars.0.damage.tireFL'],
    'missing damage value' => [function (array $data) {
        unset($data['cars'][2]['damage']['front']);

        return $data;
    }, 'progress.cars.2.damage.front'],
    'short career' => [fn (array $data) => [...$data, 'career' => [1, 0]], 'progress.career'],
    'impossible place' => [fn (array $data) => [...$data, 'career' => [9, 0, 0, 0, 0]], 'progress.career.0'],
    'duplicate record' => [fn (array $data) => [...$data, 'bests' => [['track' => 'a', 'time' => 1], ['track' => 'a', 'time' => 2]]], 'progress.bests.0.track'],
    'too many records' => [fn (array $data) => [...$data, 'bests' => array_map(fn (int $i) => ['track' => "t{$i}", 'time' => 1], range(1, 501))], 'progress.bests'],
    'record without time' => [fn (array $data) => [...$data, 'bests' => [['track' => 'a', 'time' => 0]]], 'progress.bests.0.time'],
    'record key too long' => [fn (array $data) => [...$data, 'bests' => [['track' => str_repeat('a', 65), 'time' => 1]]], 'progress.bests.0.track'],
    'no records list' => [function (array $data) {
        unset($data['bests']);

        return $data;
    }, 'progress.bests'],
]);

it('keeps the old save when a write fails halfway', function () {
    $user = User::factory()->create();
    actingAs($user);
    write($user, 0, progress())->assertOk();

    PersonalBest::creating(fn () => throw new RuntimeException('disk full'));

    write($user, 1, progress(['credits' => 1]))->assertServerError();

    expect(stored($user)['revision'])->toBe(1)
        ->and(stored($user)['progress'])->toEqual(progress());
});

function launcherDriver(): User
{
    config(['services.launcher.url' => 'https://launcher.test', 'services.launcher.client_id' => 'apex']);
    $user = User::factory()->create(['launcher_id' => 'player', 'launcher_token' => 'access', 'launcher_refresh_token' => 'refresh']);
    actingAs($user);

    return $user;
}

it('syncs twelve profile badges once and caps each goal independently', function () {
    Http::fake();
    $user = launcherDriver();
    $car = garageCar();
    $car['parts'] = array_fill_keys(array_keys($car['parts']), 3);
    $save = progress([
        'xp' => 9500,
        'cars' => [$car, garageCar(), garageCar()],
        'career' => [1, 1, 1, 1, 1],
        'bests' => [...progress()['bests'], ['track' => 'Canyon', 'time' => 42]],
    ]);
    write($user, 0, $save)->assertOk();
    write($user, 1, $save)->assertOk();
    stored($user);

    $expected = [
        'record' => 1, 'triple-threat' => 3, 'podium' => 1, 'win' => 1,
        'hat-trick' => 3, 'champion' => 5, 'night-shift' => 1, 'on-the-pace' => 2000,
        'veteran' => 9000, 'first-mod' => 1, 'full-boost' => 3, 'fully-loaded' => 7,
    ];

    Http::assertSentCount(count($expected));
    foreach ($expected as $key => $value) {
        Http::assertSent(fn ($request) => $request->method() === 'PUT'
            && $request->url() === "https://launcher.test/api/badges/{$key}"
            && $request->hasHeader('Authorization', 'Bearer access')
            && $request->data() === ['progress' => $value]);
    }
});

it('counts maxed parts on one car and ignores stale or lower progress', function () {
    Http::fake();
    $user = launcherDriver();
    $save = progress([
        'xp' => 0, 'bests' => [], 'career' => [0, 0, 0, 0, 4],
        'cars' => [
            garageCar(['parts' => ['engine' => 3, 'turbo' => 3]]),
            garageCar(['parts' => ['nitro' => 3]]),
            garageCar(),
        ],
    ]);
    write($user, 0, $save)->assertOk();
    write($user, 0, progress())->assertConflict();
    write($user, 1, [...$save, 'cars' => [garageCar(), garageCar(), garageCar()]])->assertOk();
    Http::assertSentCount(3);
    Http::assertSent(fn ($request) => str_ends_with($request->url(), '/fully-loaded') && $request['progress'] === 2);
});

it('refreshes the bearer token and retries the same badge after expiry', function () {
    $user = launcherDriver();
    Http::fake([
        '*/oauth/token' => Http::response(['access_token' => 'new', 'refresh_token' => 'rotated']),
        '*/api/badges/*' => Http::sequence()->pushStatus(401)->whenEmpty(Http::response()),
    ]);
    write($user, 0, progress())->assertOk();
    Http::assertSent(fn ($request) => $request->url() === 'https://launcher.test/oauth/token'
        && $request['grant_type'] === 'refresh_token' && $request['refresh_token'] === 'refresh'
        && $request['client_id'] === 'apex');
    Http::assertSent(fn ($request) => str_ends_with($request->url(), '/record')
        && $request->hasHeader('Authorization', 'Bearer new'));
    expect($user->fresh()->launcher_refresh_token)->toBe('rotated');
});

it('retries failed progress on load without breaking saves or syncing email users', function () {
    Http::fake(['*' => Http::sequence()->pushStatus(503)->whenEmpty(Http::response())]);
    $email = User::factory()->create();
    actingAs($email);
    write($email, 0, progress())->assertOk();
    Http::assertNothingSent();

    $user = launcherDriver();
    write($user, 0, progress())->assertOk();
    Http::assertSentCount(1);
    expect(stored($user)['revision'])->toBe(1);
    expect(Http::recorded(fn ($request) => str_ends_with($request->url(), '/record')))->toHaveCount(2);
});
