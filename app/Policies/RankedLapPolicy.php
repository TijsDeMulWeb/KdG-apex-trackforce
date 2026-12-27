<?php

namespace App\Policies;

use App\Models\User;

class RankedLapPolicy
{
    /** A game still open for one driver must not write once another one has signed in. */
    public function create(User $user, int $driverId): bool
    {
        return $user->id === $driverId;
    }
}
