<?php

namespace App\Actions;

use App\Models\Circuit;
use App\Models\User;
use Illuminate\Support\Arr;

class CreateCircuitAction
{
    /** @param array<string, mixed> $track */
    public function execute(User $user, array $track): Circuit
    {
        return $user->getConnection()->transaction(function () use ($user, $track) {
            $circuit = $user->circuits()->create(['revision' => 1, ...Arr::only($track, Circuit::$settings)]);

            $circuit->replaceRows($track);

            return $circuit;
        });
    }
}
