<?php

namespace App\Actions;

use App\Exceptions\LapRejected;
use App\Exceptions\VerifierFailed;
use App\Racing\LapReplay;
use App\Racing\VerifiedLap;
use Illuminate\Support\Facades\Process;
use Throwable;

class VerifyLap
{
    /**
     * Drives the recorded controls on the given track in the game's own simulation.
     *
     * @param  array<string, mixed>  $track  Always from the database, never from the request.
     *
     * @throws LapRejected
     * @throws VerifierFailed
     */
    public function execute(array $track, string $replay): VerifiedLap
    {
        $ticks = LapReplay::ticks($replay);

        if ($ticks === null) {
            throw new LapRejected('The recorded lap is not valid.');
        }

        $verdict = $this->verdict($track, $replay);

        if ($verdict['status'] === 'rejected') {
            throw new LapRejected($this->explain($verdict['reason'] ?? null));
        }

        $seconds = $verdict['seconds'] ?? null;

        $isUsable = $verdict['status'] === 'finished'
            && ($verdict['ticks'] ?? null) === $ticks
            && (is_float($seconds) || is_int($seconds))
            && $seconds > 0;

        if (! $isUsable) {
            throw new VerifierFailed('The lap verifier returned an unusable verdict.');
        }

        return new VerifiedLap($ticks, $seconds);
    }

    /**
     * @param  array<string, mixed>  $track
     * @return array<string, mixed>
     */
    private function verdict(array $track, string $replay): array
    {
        try {
            $result = Process::timeout(config('services.lap_verifier.timeout'))
                ->input(json_encode(['track' => $track, 'replay' => $replay], JSON_THROW_ON_ERROR))
                ->run([config('services.lap_verifier.node'), base_path('build/verifyLap.mjs')]);
        } catch (Throwable $exception) {
            throw new VerifierFailed('The lap verifier did not finish.', previous: $exception);
        }

        if ($result->failed()) {
            throw new VerifierFailed("The lap verifier failed: {$result->errorOutput()}");
        }

        $verdict = json_decode($result->output(), true);

        if (! is_array($verdict) || ! is_string($verdict['status'] ?? null)) {
            throw new VerifierFailed('The lap verifier returned malformed output.');
        }

        return $verdict;
    }

    private function explain(mixed $reason): string
    {
        return match ($reason) {
            'recovered' => 'The car was put back on the road. Drive the whole lap without recovering.',
            'incomplete' => 'The lap did not reach the finish on the saved circuit.',
            default => 'The recorded lap does not match the saved circuit.',
        };
    }
}
