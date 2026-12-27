<?php

namespace App\Policies;

use App\Models\Circuit;
use App\Models\User;

class CircuitPolicy
{
    public function viewAny(User $user): bool
    {
        return true;
    }

    public function view(User $user, Circuit $circuit): bool
    {
        return $circuit->user_id === $user->id;
    }

    /** A game still open for one driver must not write once another one has signed in. */
    public function create(User $user, int $driverId): bool
    {
        return $user->id === $driverId;
    }

    public function update(User $user, Circuit $circuit, int $driverId): bool
    {
        return $user->id === $driverId && $this->view($user, $circuit);
    }

    public function delete(User $user, Circuit $circuit): bool
    {
        return $this->view($user, $circuit);
    }
}
