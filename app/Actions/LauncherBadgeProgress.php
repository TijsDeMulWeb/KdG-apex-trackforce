<?php

namespace App\Actions;

use App\Models\CircuitPublication;
use App\Models\GarageCar;
use App\Models\RankedLap;
use App\Models\User;

class LauncherBadgeProgress
{
    /** @return array<string, int> */
    public function forPlayer(User $user): array
    {
        $progress = [
            'track-designer' => (int) $user->circuits()->exists(),
            'open-for-racing' => (int) CircuitPublication::ownedBy($user)->exists(),
            'on-the-board' => (int) RankedLap::whereBelongsTo($user)->exists(),
        ];

        $profile = $user->driverProfile()->stored()->with('cars')->first();

        if (! $profile) {
            return $progress;
        }

        $records = $profile->personalBests()->count();
        $wins = $profile->careerResults()->where('position', 1)->pluck('event');
        $bestPosition = $profile->careerResults()->min('position');
        $highestUpgrade = 0;
        $maxedParts = 0;

        foreach ($profile->cars as $car) {
            $maxedOnCar = 0;

            foreach (GarageCar::$parts as $part) {
                $level = (int) $car->getAttribute("part_{$part}");
                $highestUpgrade = max($highestUpgrade, $level);

                if ($level === 3) {
                    $maxedOnCar++;
                }
            }

            $maxedParts = max($maxedParts, $maxedOnCar);
        }

        return [
            ...$progress,
            'record' => min(1, $records),
            'triple-threat' => min(3, $records),
            'podium' => (int) ($bestPosition !== null && $bestPosition <= 3),
            'win' => min(1, $wins->count()),
            'hat-trick' => min(3, $wins->count()),
            'champion' => $wins->count(),
            'night-shift' => (int) $wins->contains(4),
            'on-the-pace' => min(2000, $profile->xp),
            'veteran' => min(9000, $profile->xp),
            'first-mod' => min(1, $highestUpgrade),
            'full-boost' => (int) $profile->cars->max('part_nitro'),
            'fully-loaded' => $maxedParts,
        ];
    }
}
