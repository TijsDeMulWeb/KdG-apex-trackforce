<?php

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;

use function Pest\Laravel\actingAs;
use function Pest\Laravel\assertAuthenticatedAs;
use function Pest\Laravel\assertGuest;
use function Pest\Laravel\from;
use function Pest\Laravel\get;
use function Pest\Laravel\post;

uses(RefreshDatabase::class);

beforeEach(function () {
    $this->withoutVite();
});

function registration(array $overrides = []): array
{
    return [
        'name' => 'Alex',
        'email' => 'alex@example.com',
        'password' => 'correct-horse',
        'password_confirmation' => 'correct-horse',
        ...$overrides,
    ];
}

it('shows the registration and login forms to guests', function (string $route) {
    get(route($route))->assertOk();
})->with(['register.create', 'login.create']);

it('registers a player and signs them in with a new session', function () {
    get(route('register.create'));
    $sessionId = session()->getId();

    post(route('register.store'), registration(['email' => ' Alex@Example.com ']))
        ->assertRedirect(route('game.index'));

    $user = User::where('email', 'alex@example.com')->sole();

    assertAuthenticatedAs($user);
    expect($user->password)->not->toBe('correct-horse')
        ->and(session()->getId())->not->toBe($sessionId);
});

it('rejects invalid registrations', function (array $overrides, string $field) {
    User::factory()->create(['email' => 'taken@example.com']);

    from(route('register.create'))
        ->post(route('register.store'), registration($overrides))
        ->assertRedirect(route('register.create'))
        ->assertSessionHasErrors($field);

    assertGuest();
    expect(User::count())->toBe(1);
})->with([
    'duplicate email' => [['email' => 'TAKEN@example.com'], 'email'],
    'short password' => [['password' => 'short', 'password_confirmation' => 'short'], 'password'],
    'unconfirmed password' => [['password_confirmation' => 'something-else'], 'password'],
    'missing name' => [['name' => ''], 'name'],
    'name too long for the game' => [['name' => 'Fifteen letters'], 'name'],
]);

it('signs a player in with a new session', function () {
    $user = User::factory()->create(['email' => 'alex@example.com']);

    get(route('login.create'));
    $sessionId = session()->getId();

    post(route('login.store'), ['email' => 'Alex@example.com', 'password' => 'password'])
        ->assertRedirect(route('game.index'));

    assertAuthenticatedAs($user);
    expect(session()->getId())->not->toBe($sessionId);
});

it('rejects a bad password', function () {
    $user = User::factory()->create();

    from(route('login.create'))
        ->post(route('login.store'), ['email' => $user->email, 'password' => 'wrong-password'])
        ->assertRedirect(route('login.create'))
        ->assertSessionHasErrors('email');

    assertGuest();
});

it('throttles repeated failed logins', function () {
    $user = User::factory()->create();

    foreach (range(1, 5) as $attempt) {
        post(route('login.store'), ['email' => $user->email, 'password' => 'wrong-password']);
    }

    post(route('login.store'), ['email' => $user->email, 'password' => 'password'])
        ->assertSessionHasErrors('email');

    assertGuest();
});

it('logs a player out', function () {
    actingAs(User::factory()->create());

    post(route('logout.destroy'))->assertRedirect(route('game.index'));

    assertGuest();
});

it('rejects a logout by a guest', function () {
    post(route('logout.destroy'))->assertRedirect(route('login.create'));
});

it('keeps signed in players away from the guest forms', function (string $route) {
    actingAs(User::factory()->create());

    get(route($route))->assertRedirect(route('game.index'));
})->with(['register.create', 'login.create']);

it('hands the game the links that match the session', function () {
    get(route('game.index'))
        ->assertSee(route('launcher.redirect'))
        ->assertSee(route('login.create'))
        ->assertSee(route('register.create'))
        ->assertDontSee(route('logout.destroy'))
        ->assertDontSee(route('driverProfile.show'));

    $user = User::factory()->create(['name' => 'Alex']);
    actingAs($user);

    get(route('game.index'))
        ->assertSee('data-name="Alex"', false)
        ->assertSee("data-id=\"{$user->id}\"", false)
        ->assertSee('data-load-url="'.route('driverProfile.show').'"', false)
        ->assertSee('data-save-url="'.route('driverProfile.update').'"', false)
        ->assertSee('data-csrf="', false)
        ->assertSee(route('logout.destroy'))
        ->assertDontSee(route('register.create'));
});
