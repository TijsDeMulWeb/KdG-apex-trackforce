<?php

namespace App\Actions;

use App\Models\DriverProfile;
use App\Models\GarageCar;
use App\Models\User;

class SaveDriverProfileAction
{
    /**
     * Returns false, without changing anything, when the save moved on from the given revision.
     *
     * @param  array<string, mixed>  $progress
     */
    public function execute(User $user, int $revision, array $progress): bool
    {
        return $user->getConnection()->transaction(function () use ($user, $revision, $progress) {
            if ($revision === 0) {
                $user->driverProfile()->createOrFirst();
            }

            $claimed = $user->driverProfile()
                ->where('revision', $revision)
                ->update([
                    'revision' => $revision + 1,
                    'credits' => $progress['credits'],
                    'xp' => $progress['xp'],
                    'selected_car' => $progress['car'],
                ]);

            if (! $claimed) {
                return false;
            }

            $this->replaceRelated($user->driverProfile()->sole(), $progress);

            return true;
        });
    }

    /** @param array<string, mixed> $progress */
    private function replaceRelated(DriverProfile $profile, array $progress): void
    {
        $profile->cars()->delete();
        $profile->careerResults()->delete();
        $profile->personalBests()->delete();

        foreach ($progress['cars'] as $car => $setup) {
            $profile->cars()->create(GarageCar::attributesFor($car, $setup));
        }

        foreach ($progress['career'] as $event => $position) {
            if ($position === 0) {
                continue;
            }

            $profile->careerResults()->create(['event' => $event, 'position' => $position]);
        }

        foreach ($progress['bests'] as $best) {
            $profile->personalBests()->create(['track' => $best['track'], 'seconds' => $best['time']]);
        }
    }
}
