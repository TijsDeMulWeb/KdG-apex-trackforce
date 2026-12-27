<?php

namespace App\Actions;

use App\Models\CircuitPublication;

class UnpublishCircuitAction
{
    public function execute(CircuitPublication $publication): void
    {
        $publication->getConnection()->transaction(function () use ($publication) {
            $publication->delete();
            $publication->snapshot->delete();
        });
    }
}
