<?php

namespace App\Http\Controllers;

use Laravel\Socialite\Facades\Socialite;
use Symfony\Component\HttpFoundation\RedirectResponse;

class RedirectToLauncherController extends Controller
{
    public function __invoke(): RedirectResponse
    {
        return Socialite::driver('launcher')->redirect();
    }
}
