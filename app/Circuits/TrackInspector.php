<?php

namespace App\Circuits;

/**
 * The server copy of inspectTrack in src/save.ts, with the same limits and messages.
 * Change both together; tests/fixtures/circuits.json runs through both.
 */
class TrackInspector
{
    /** @var array<string, int|float> */
    public static array $limits = [
        'edge' => 2500,
        'height' => 80,
        'slope' => 0.38,
        'spacing' => 9,
        'loopSpan' => 240,
        'crossing' => 5,
        'overlap' => 4.5,
        'nodes' => 120,
        'length' => 9000,
    ];

    /** @var array<int, string> */
    private static array $biomes = ['circuit', 'coast', 'forest', 'desert', 'city'];

    /** @var array<int, string> */
    private static array $props = ['tree', 'building', 'barrier', 'stand', 'pit', 'light', 'advert', 'sign', 'rock', 'checkpoint'];

    /** Why the circuit cannot be driven, or an empty string. */
    public function problem(mixed $track): string
    {
        return $this->shapeProblem($track)
            ?: $this->nodeProblem($track['points'])
            ?: $this->lengthProblem($track['points'])
            ?: $this->objectProblem($track['props'])
            ?: $this->roadProblem($track);
    }

    private function shapeProblem(mixed $track): string
    {
        $name = $track['name'] ?? null;

        if (! is_array($track) || ! is_string($name) || $this->isBlank($name) || strlen(mb_convert_encoding($name, 'UTF-16LE', 'UTF-8')) > 64) {
            return 'Enter a name of up to 32 characters.';
        }

        $points = $track['points'] ?? null;

        if (! is_array($points) || ! array_is_list($points) || count($points) < 3 || count($points) > self::$limits['nodes']) {
            return 'Place 3 to 120 road nodes to close the circuit.';
        }

        $props = $track['props'] ?? null;

        if (! is_array($props) || ! array_is_list($props) || count($props) > 350) {
            return 'Use at most 350 objects.';
        }

        $start = $track['start'] ?? null;

        $valid = in_array($track['biome'] ?? null, self::$biomes, true)
            && in_array($track['weather'] ?? null, ['clear', 'rain', 'mist'], true)
            && in_array($track['surface'] ?? null, ['asphalt', 'concrete', 'gravel'], true)
            && $this->within($track['width'] ?? null, 7, 24)
            && $this->within($track['hour'] ?? null, 0, 24)
            && $this->within($track['scenery'] ?? null, 0, 1)
            && $this->within($track['terrain'] ?? null, 0, 1)
            && is_bool($track['walls'] ?? null)
            && $this->within($start, 0, count($points) - 1)
            && floor($start) == $start;

        return $valid ? '' : 'Check track settings and the start node.';
    }

    /** @param array<int, mixed> $points */
    private function nodeProblem(array $points): string
    {
        $edge = self::$limits['edge'];

        foreach ($points as $i => $p) {
            $next = ($i + 1) % count($points);
            $valid = is_array($p)
                && $this->within($p['x'] ?? null, -$edge, $edge)
                && $this->within($p['z'] ?? null, -$edge, $edge)
                && $this->within($p['h'] ?? null, 0, self::$limits['height'])
                && (! array_key_exists('w', $p) || $this->within($p['w'], 7, 24))
                && (! array_key_exists('type', $p) || in_array($p['type'], ['road', 'jump', 'bridge', 'tunnel', 'loop'], true))
                && (! array_key_exists('sharp', $p) || is_bool($p['sharp']));

            if (! $valid) {
                return 'Invalid road node '.($i + 1).'.';
            }

            $b = $points[$next];

            if (! is_array($b)) {
                return 'Missing road node.';
            }

            $span = hypot($p['x'] - $this->number($b['x'] ?? null), $p['z'] - $this->number($b['z'] ?? null));
            $climb = abs($p['h'] - $this->number($b['h'] ?? null));

            if (($p['type'] ?? null) === 'loop' && ($span < self::$limits['loopSpan'] || $climb != 0)) {
                return 'Loop after node '.($i + 1).' needs a level section of at least 240 m.';
            }

            if ($span < self::$limits['spacing']) {
                return 'Separate nodes '.($i + 1).' and '.($next + 1).' by at least 9 m.';
            }

            if ($climb > $span * self::$limits['slope']) {
                return 'Reduce the slope after node '.($i + 1).'.';
            }
        }

        return '';
    }

    /** @param array<int, array<string, mixed>> $points */
    private function lengthProblem(array $points): string
    {
        $length = 0;

        foreach ($points as $i => $p) {
            $b = $points[($i + 1) % count($points)];
            $length += hypot($p['x'] - $b['x'], $p['z'] - $b['z']) + (($p['type'] ?? null) === 'loop' ? 141 : 0);
        }

        return $length < 95 || $length > self::$limits['length'] ? 'Track length must be between 95 m and 9 km.' : '';
    }

    /** @param array<int, mixed> $props */
    private function objectProblem(array $props): string
    {
        foreach ($props as $o) {
            $valid = is_array($o)
                && in_array($o['kind'] ?? null, self::$props, true)
                && $this->within($o['x'] ?? null, -2500, 2500)
                && $this->within($o['z'] ?? null, -2500, 2500)
                && $this->within($o['h'] ?? null, -5, 100)
                && $this->within($o['yaw'] ?? null, -100, 100)
                && $this->within($o['scale'] ?? null, 0.25, 4);

            if (! $valid) {
                return 'An object is outside the editing limits.';
            }
        }

        return '';
    }

    /** @param array<string, mixed> $track */
    private function roadProblem(array $track): string
    {
        $course = new Course($track);
        $cells = [];

        for ($i = 0; $i < count($course->samples); $i += 2) {
            $a = $course->samples[$i];
            $x = (int) floor($a['x'] / 6);
            $z = (int) floor($a['z'] / 6);

            for ($dx = -1; $dx <= 1; $dx++) {
                for ($dz = -1; $dz <= 1; $dz++) {
                    foreach ($cells[($x + $dx).','.($z + $dz)] ?? [] as $b) {
                        $arc = $a['s'] - $b['s'];
                        $touches = $arc > 25
                            && $course->length - $arc > 25
                            && abs($a['y'] - $b['y']) < self::$limits['crossing']
                            && hypot($a['x'] - $b['x'], $a['z'] - $b['z']) < self::$limits['overlap'];

                        if ($touches) {
                            return 'Roads overlap near node '.($a['index'] + 1).'. Separate them or raise one by at least 5 m.';
                        }
                    }
                }
            }

            $cells["{$x},{$z}"][] = $a;
        }

        foreach ($track['props'] as $o) {
            if ($o['kind'] !== 'checkpoint') {
                continue;
            }

            $sample = $course->nearest($o['x'], $o['z'], $o['h']);

            if ($sample['loop'] !== null) {
                return 'Place checkpoints outside the loop.';
            }

            if (hypot($sample['x'] - $o['x'], $sample['z'] - $o['z']) > $sample['width'] * 0.5) {
                return 'Move the checkpoint onto the road.';
            }
        }

        return '';
    }

    /** The whitespace JavaScript's trim() removes. */
    private function isBlank(string $text): bool
    {
        return preg_match('/^[\t\n\x0B\f\r \x{A0}\x{1680}\x{2000}-\x{200A}\x{2028}\x{2029}\x{202F}\x{205F}\x{3000}\x{FEFF}]*$/u', $text) === 1;
    }

    private function within(mixed $value, int|float $min, int|float $max): bool
    {
        return (is_int($value) || is_float($value)) && $value >= $min && $value <= $max;
    }

    /** NAN compares false with everything, just like the missing values in the game's checks. */
    private function number(mixed $value): float
    {
        return is_int($value) || is_float($value) ? (float) $value : NAN;
    }
}
