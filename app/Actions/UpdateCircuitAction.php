<?php

namespace App\Actions;

use App\Models\Circuit;
use Illuminate\Support\Arr;

class UpdateCircuitAction
{
    /**
     * Returns false, without changing anything, when the circuit moved on from the given revision.
     *
     * @param  array<string, mixed>  $track
     */
    public function execute(Circuit $circuit, int $revision, array $track): bool
    {
        return $circuit->getConnection()->transaction(function () use ($circuit, $revision, $track) {
            $claimed = Circuit::whereKey($circuit->getKey())
                ->where('revision', $revision)
                ->update(['revision' => $revision + 1, ...Arr::only($track, Circuit::$settings)]);

            if (! $claimed) {
                return false;
            }

            $circuit->replaceRows($track);

            return true;
        });
    }
}
