<?php

namespace App\Racing;

/** The text format that src/racing/replay.ts records, with the same limits. Change both together. */
class LapReplay
{
    public static int $maxTicks = 72000;

    public static int $maxLength = 1_500_000;

    /** The number of physics ticks in the replay, or null when it is malformed or too long. */
    public static function ticks(string $replay): ?int
    {
        if (strlen($replay) > self::$maxLength) {
            return null;
        }

        $total = 0;

        foreach (explode(';', $replay) as $run) {
            if (preg_match('/^(\d{1,5}),(-?\d{1,3}),(\d{1,3}),(\d{1,3}),[0-7]\z/', $run, $values) !== 1) {
                return null;
            }

            [, $ticks, $steer, $throttle, $brake] = array_map(intval(...), $values);

            $total += $ticks;

            if ($ticks < 1 || $total > self::$maxTicks) {
                return null;
            }

            if (max(abs($steer), $throttle, $brake) > 100) {
                return null;
            }
        }

        return $total;
    }
}
