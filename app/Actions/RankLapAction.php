<?php

namespace App\Actions;

use App\Models\CircuitPublication;
use App\Models\RankedLap;
use App\Models\User;

class RankLapAction
{
    public function __construct(
        private VerifyLap $verifyLap,
    ) {}

    /** Returns null, without changing anything, when the publication no longer shows the given revision. */
    public function execute(CircuitPublication $publication, User $driver, int $revision, string $replay): ?RankedLap
    {
        $active = $this->activeSnapshot($publication, $revision);

        if ($active === null) {
            return null;
        }

        [$snapshotId, $track] = $active;

        $lap = $this->verifyLap->execute($track, $replay);

        return $publication->getConnection()->transaction(function () use ($publication, $driver, $revision, $snapshotId, $lap) {
            if (! $this->claim($publication, $snapshotId)) {
                return null;
            }

            return $this->keepFaster($publication, $driver, $revision, $lap->ticks);
        });
    }

    /** @return array{int, array<string, mixed>}|null */
    private function activeSnapshot(CircuitPublication $publication, int $revision): ?array
    {
        return $publication->getConnection()->transaction(function () use ($publication, $revision) {
            $publication->refresh();

            if ($publication->revision !== $revision) {
                return null;
            }

            return [$publication->snapshot_id, $publication->snapshot->toTrack()];
        });
    }

    /**
     * SQLite ignores row locks, so writing first keeps other writers out while the snapshot is checked.
     * The write changes nothing and leaves the publication's timestamps alone.
     */
    private function claim(CircuitPublication $publication, int $snapshotId): bool
    {
        $unchanged = CircuitPublication::whereKey($publication->getKey())->where('snapshot_id', $snapshotId);

        $unchanged->clone()->toBase()->update(['snapshot_id' => $snapshotId]);

        return $unchanged->lockForUpdate()->exists();
    }

    /** The database compares the times, so a slower lap can never overwrite a faster one. */
    private function keepFaster(CircuitPublication $publication, User $driver, int $revision, int $ticks): RankedLap
    {
        $lap = $publication->rankedLaps()->createOrFirst(
            ['revision' => $revision, 'user_id' => $driver->id],
            ['ticks' => $ticks, 'achieved_at' => now()],
        );

        if ($lap->wasRecentlyCreated) {
            return $lap;
        }

        RankedLap::whereKey($lap->getKey())
            ->where('ticks', '>', $ticks)
            ->update(['ticks' => $ticks, 'achieved_at' => now()]);

        return $lap;
    }
}
