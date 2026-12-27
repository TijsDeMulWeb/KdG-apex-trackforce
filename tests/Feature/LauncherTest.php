<?php

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Socialite\Facades\Socialite;
use Laravel\Socialite\Two\User as LauncherUser;

use function Pest\Laravel\assertAuthenticatedAs;
use function Pest\Laravel\assertGuest;
use function Pest\Laravel\get;
use function Pest\Laravel\post;

uses(RefreshDatabase::class);

beforeEach(function () {
    config(['services.launcher' => [
        'url' => 'https://launcher.example.com',
        'client_id' => 'game',
        'client_secret' => null,
        'redirect' => route('launcher.callback'),
    ]]);
});

it('starts launcher login with state and PKCE', function () {
    $response = get(route('launcher.redirect'))->assertRedirect();
    $url = $response->headers->get('Location');
    parse_str(parse_url($url, PHP_URL_QUERY), $query);

    expect($url)->toStartWith('https://launcher.example.com/oauth/authorize?')
        ->and($query['client_id'])->toBe('game')
        ->and($query['redirect_uri'])->toBe(route('launcher.callback'))
        ->and($query['state'])->toBe(session('state'))->not->toBeEmpty()
        ->and($query['code_challenge_method'])->toBe('S256')
        ->and($query['code_challenge'])->not->toBeEmpty();
});

it('signs the same driver in again and replaces encrypted tokens', function () {
    $player = (new LauncherUser)->map(['id' => 'player-1', 'name' => 'Alex Lane']);
    Socialite::shouldReceive('driver')->with('launcher')->twice()->andReturnSelf();
    Socialite::shouldReceive('user')->twice()->andReturn($player);

    foreach (['first', 'second'] as $attempt) {
        $player->setToken("access-{$attempt}")->setRefreshToken("refresh-{$attempt}");
        get(route('launcher.callback', ['code' => $attempt]))->assertRedirect(route('game.index'));

        $user = User::sole();
        assertAuthenticatedAs($user);
        expect($user->launcher_id)->toBe('player-1')
            ->and($user->name)->toBe('Alex Lane')
            ->and($user->launcher_token)->toBe($player->token)
            ->and($user->launcher_refresh_token)->toBe($player->refreshToken)
            ->and($user->getRawOriginal('launcher_token'))->not->toBe($player->token)
            ->and($user->getRawOriginal('launcher_refresh_token'))->not->toBe($player->refreshToken)
            ->and($user->toArray())->not->toHaveKeys(['launcher_token', 'launcher_refresh_token']);
        post(route('logout.destroy'));
    }
});

it('keeps the player signed out on cancellation or invalid state', function (array $query) {
    get(route('launcher.callback', $query))
        ->assertRedirect(route('login.create'))
        ->assertSessionHasErrors('launcher');

    assertGuest();
    expect(User::count())->toBe(0);
})->with([[['error' => 'access_denied']], [['code' => 'abc', 'state' => 'wrong']]]);
