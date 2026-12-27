<?php

namespace App\Policies;

use App\Models\DriverProfile;
use App\Models\User;

class DriverProfilePolicy
{
    public function view(User $user, ?DriverProfile $driverProfile = null): bool
    {
        if ($driverProfile === null) {
            return true;
        }

        return $driverProfile->user_id === $user->id;
    }

    /** A game still open for one driver must not write once another one has signed in. */
    public function update(User $user, int $driverId): bool
    {
        return $user->id === $driverId;
    }
}
