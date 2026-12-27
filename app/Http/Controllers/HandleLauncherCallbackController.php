<?php

namespace App\Http\Controllers;

use App\Models\User;
use GuzzleHttp\Exception\GuzzleException;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Laravel\Socialite\Facades\Socialite;
use Laravel\Socialite\Two\InvalidStateException;

class HandleLauncherCallbackController extends Controller
{
    public function __invoke(Request $request): RedirectResponse
    {
        if ($request->has('error') || ! $request->filled('code')) {
            return $this->failedLogin();
        }

        try {
            $player = Socialite::driver('launcher')->user();
        } catch (InvalidStateException|GuzzleException) {
            return $this->failedLogin();
        }

        if (blank($player->getId()) || blank($player->token)) {
            return $this->failedLogin();
        }

        $user = User::firstOrNew(['launcher_id' => $player->getId()]);
        $user->name = trim($player->getName());
        $user->launcher_token = $player->token;
        $user->launcher_refresh_token = $player->refreshToken;
        $user->save();

        Auth::login($user);
        $request->session()->regenerate();

        return redirect()->route('game.index');
    }

    private function failedLogin(): RedirectResponse
    {
        return redirect()->route('login.create')->withErrors([
            'launcher' => 'Launcher sign-in was cancelled or expired. Please try again.',
        ]);
    }
}
