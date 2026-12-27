<?php

namespace App\Actions;

use App\Models\Circuit;
use App\Models\CircuitPublication;
use App\Racing\VerifiedLap;
use Illuminate\Support\Arr;
use Illuminate\Support\Str;

class PublishCircuitAction
{
    public function __construct(
        private VerifyLap $verifyLap,
    ) {}

    /** Returns null, without changing anything, when the circuit moved on from the given revision. */
    public function execute(Circuit $circuit, int $revision, string $replay): ?CircuitPublication
    {
        $track = $this->storedTrack($circuit, $revision);

        if ($track === null) {
            return null;
        }

        $lap = $this->verifyLap->execute($track, $replay);

        return $circuit->getConnection()->transaction(function () use ($circuit, $revision, $track, $lap) {
            if (! $this->claim($circuit, $revision)) {
                return null;
            }

            return $this->replacePublication($circuit, $revision, $track, $lap);
        });
    }

    /** @return array<string, mixed>|null */
    private function storedTrack(Circuit $circuit, int $revision): ?array
    {
        return $circuit->getConnection()->transaction(function () use ($circuit, $revision) {
            $circuit->refresh()->load(['points', 'props']);

            return $circuit->revision === $revision ? $circuit->toTrack() : null;
        });
    }

    /** SQLite ignores row locks, so writing first keeps other writers out while the revision is checked. */
    private function claim(Circuit $circuit, int $revision): bool
    {
        Circuit::whereKey($circuit->getKey())->touch();

        return Circuit::whereKey($circuit->getKey())->where('revision', $revision)->lockForUpdate()->exists();
    }

    /** @param array<string, mixed> $track */
    private function replacePublication(Circuit $circuit, int $revision, array $track, VerifiedLap $lap): CircuitPublication
    {
        $snapshot = Circuit::create(['revision' => $revision, ...Arr::only($track, Circuit::$settings)]);
        $snapshot->replaceRows($track);

        $publication = $circuit->publication()->firstOrNew([], ['token' => Str::random(20)]);
        $previousSnapshot = $publication->snapshot;

        $publication->user()->associate($circuit->user_id);
        $publication->snapshot()->associate($snapshot);
        // The database keeps 14 significant digits, so more would read back as another time.
        $publication->fill(['revision' => $revision, 'seconds' => round($lap->seconds, 6)])->save();

        $previousSnapshot?->delete();

        return $publication;
    }
}
