<?php

namespace App\Policies;

use App\Models\CircuitPublication;
use App\Models\User;

class CircuitPublicationPolicy
{
    public function delete(User $user, CircuitPublication $publication): bool
    {
        return $publication->user_id === $user->id;
    }
}
