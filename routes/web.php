<?php

use App\Http\Controllers\CircuitPublicationsController;
use App\Http\Controllers\CircuitsController;
use App\Http\Controllers\CommunityCircuitsController;
use App\Http\Controllers\DriverProfilesController;
use App\Http\Controllers\HandleLauncherCallbackController;
use App\Http\Controllers\RankedLapsController;
use App\Http\Controllers\RedirectToLauncherController;
use App\Http\Controllers\RegistrationsController;
use App\Http\Controllers\SessionsController;
use App\Http\Middleware\SyncPlayerBadges;
use App\Models\Circuit;
use App\Models\DriverProfile;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Route;

Route::view('/', 'game')->name('game.index');

Route::get('community', [CommunityCircuitsController::class, 'index'])->name('community.index');
Route::get('publications/{publication}', [CircuitPublicationsController::class, 'show'])
    ->missing(fn (Request $request) => $request->wantsJson()
        ? response()->json(['message' => 'This circuit was withdrawn.'], 404)
        : response()->view('game', ['withdrawn' => true], 404))
    ->name('publications.show');
Route::get('publications/{publication}/ranked-laps', [RankedLapsController::class, 'index'])->name('rankedLaps.index');

Route::middleware('guest')->group(function () {
    Route::get('auth/redirect', RedirectToLauncherController::class)->name('launcher.redirect');
    Route::get('auth/callback', HandleLauncherCallbackController::class)->name('launcher.callback');
    Route::get('register', [RegistrationsController::class, 'create'])->name('register.create');
    Route::post('register', [RegistrationsController::class, 'store'])->middleware('throttle:10,1')->name('register.store');
    Route::get('login', [SessionsController::class, 'create'])->name('login.create');
    Route::post('login', [SessionsController::class, 'store'])->name('login.store');
});

Route::post('logout', [SessionsController::class, 'destroy'])->middleware('auth')->name('logout.destroy');

Route::middleware('auth')->group(function () {
    Route::get('driver-profile', [DriverProfilesController::class, 'show'])->can('view', DriverProfile::class)->middleware(SyncPlayerBadges::class)->name('driverProfile.show');
    Route::put('driver-profile', [DriverProfilesController::class, 'update'])->middleware(SyncPlayerBadges::class)->name('driverProfile.update');

    Route::get('circuits', [CircuitsController::class, 'index'])->can('viewAny', Circuit::class)->name('circuits.index');
    Route::post('circuits', [CircuitsController::class, 'store'])->middleware(SyncPlayerBadges::class)->name('circuits.store');
    Route::get('circuits/{circuit}', [CircuitsController::class, 'show'])->can('view', 'circuit')->name('circuits.show');
    Route::put('circuits/{circuit}', [CircuitsController::class, 'update'])->name('circuits.update');
    Route::delete('circuits/{circuit}', [CircuitsController::class, 'destroy'])->can('delete', 'circuit')->name('circuits.destroy');

    Route::post('circuits/{circuit}/publications', [CircuitPublicationsController::class, 'store'])->middleware('throttle:6,1')->middleware(SyncPlayerBadges::class)->name('publications.store');
    Route::delete('publications/{publication}', [CircuitPublicationsController::class, 'destroy'])->can('delete', 'publication')->name('publications.destroy');
    Route::post('publications/{publication}/ranked-laps', [RankedLapsController::class, 'store'])->middleware('throttle:6,1,rankedLaps')->middleware(SyncPlayerBadges::class)->name('rankedLaps.store');
});
