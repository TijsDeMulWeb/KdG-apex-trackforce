<?php

use App\Models\Circuit;
use App\Models\CircuitPublication;
use App\Models\User;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Arr;
use Illuminate\Support\Str;

use function Pest\Laravel\actingAs;
use function Pest\Laravel\get;
use function Pest\Laravel\getJson;

uses(RefreshDatabase::class);

beforeEach(fn () => $this->withoutVite());

function communityTrack(string $name): array
{
    return [...json_decode(file_get_contents(__DIR__.'/../fixtures/lap.json'), true)['track'], 'name' => $name];
}

function communityCircuit(?User $user, string $name): Circuit
{
    $track = communityTrack($name);
    $circuit = new Circuit(Arr::only($track, Circuit::$settings));
    $circuit->user()->associate($user)->save();
    $circuit->replaceRows($track);

    return $circuit;
}

function communityPublication(string $name, ?User $user = null): CircuitPublication
{
    $user ??= User::factory()->create();

    $publication = new CircuitPublication(['token' => Str::random(20), 'revision' => 1, 'seconds' => 61.25]);
    $publication->user()->associate($user);
    $publication->circuit()->associate(communityCircuit($user, "Draft of {$name}"));
    $publication->snapshot()->associate(communityCircuit(null, $name));
    $publication->save();

    return $publication;
}

function communityTitles(array $query = []): array
{
    return getJson(route('community.index', $query))->assertOk()->json('publications.*.title');
}

it('is empty when nothing is published', function () {
    communityCircuit(User::factory()->create(), 'Private draft');

    getJson(route('community.index'))->assertOk()->assertExactJson(['publications' => [], 'page' => 1, 'lastPage' => 1]);
});

it('shows guests only public data of published circuits', function () {
    $user = User::factory()->create(['name' => 'Ada', 'email' => 'ada@example.com']);
    $publication = communityPublication('Harbor Loop', $user);
    communityCircuit($user, 'Private draft');

    $response = getJson(route('community.index'))->assertOk();
    $item = $response->json('publications.0');

    expect($response->json('publications'))->toHaveCount(1)
        ->and(array_keys($response->json()))->toBe(['publications', 'page', 'lastPage'])
        ->and(array_keys($item))->toBe(['title', 'driver', 'length', 'seconds', 'layout', 'url'])
        ->and(array_keys($item['layout']))->toBe(['width', 'start', 'points'])
        ->and($item['title'])->toBe('Harbor Loop')
        ->and($item['driver'])->toBe('Ada')
        ->and($item['length'])->toBeGreaterThan(100)
        ->and($item['seconds'])->toBe(61.25)
        ->and($item['layout']['points'])->toBe(communityTrack('')['points'])
        ->and($item['url'])->toBe(route('publications.show', $publication))
        ->and($response->getContent())->not->toContain('ada@example.com', 'Private draft', 'Draft of', '"id"', 'user_id');
});

it('pages the newest publications first without lazy loading', function () {
    foreach (range(1, 14) as $number) {
        $this->travel(1)->minutes();
        communityPublication("Circuit {$number}");
    }

    Model::preventLazyLoading();

    $first = getJson(route('community.index'))->assertOk();
    $second = getJson(route('community.index', ['page' => 2]))->assertOk();

    Model::preventLazyLoading(false);

    expect($first->json('publications'))->toHaveCount(12)
        ->and($first->json('publications.0.title'))->toBe('Circuit 14')
        ->and($first->json('lastPage'))->toBe(2)
        ->and($second->json('publications.*.title'))->toBe(['Circuit 2', 'Circuit 1'])
        ->and($second->json('page'))->toBe(2);
});

it('searches published titles only and takes wildcards literally', function () {
    communityPublication('Harbor Loop');
    communityPublication('100% Grip');
    communityPublication('Snake_Pass');
    communityPublication('Wow! Ring');

    expect(communityTitles(['search' => 'harbor']))->toBe(['Harbor Loop'])
        ->and(communityTitles(['search' => '%']))->toBe(['100% Grip'])
        ->and(communityTitles(['search' => '_']))->toBe(['Snake_Pass'])
        ->and(communityTitles(['search' => '!']))->toBe(['Wow! Ring'])
        ->and(communityTitles(['search' => 'Draft of']))->toBe([])
        ->and(communityTitles(['search' => '']))->toHaveCount(4);
});

it('rejects a search that is no title', function () {
    getJson(route('community.index', ['search' => str_repeat('a', 33)]))->assertUnprocessable();
    getJson(route('community.index', ['page' => 0]))->assertUnprocessable();
});

it('hands a guest the tested track to race', function () {
    $publication = communityPublication('Harbor Loop');

    getJson(route('publications.show', $publication))
        ->assertOk()
        ->assertExactJson([
            ...getJson(route('community.index'))->json('publications.0'),
            'track' => communityTrack('Harbor Loop'),
            'revision' => $publication->revision,
            'standingsUrl' => route('rankedLaps.index', $publication),
            'rankUrl' => route('rankedLaps.store', $publication),
        ]);
});

it('says so when a publication was withdrawn', function () {
    $publication = communityPublication('Harbor Loop');
    $url = route('publications.show', $publication);
    actingAs($publication->user)->deleteJson(route('publications.destroy', $publication))->assertOk();
    auth()->logout();

    getJson($url)->assertNotFound();
    get($url)->assertNotFound()->assertSee('id="withdrawn"', false);
    expect(communityTitles())->toBe([]);
});

it('gives guests and members the community address', function () {
    get(route('game.index'))->assertSee('data-community-url="'.route('community.index').'"', false);
    actingAs(User::factory()->create());
    get(route('game.index'))->assertSee('data-community-url="'.route('community.index').'"', false);
});
