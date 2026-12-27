<?php

namespace App\Circuits;

/**
 * The road as src/course.ts builds it, limited to what the circuit checks read.
 * Change both together; tests/fixtures/circuits.json compares them.
 */
class Course
{
    public float $length = 0;

    public float $spacing = 0;

    /** @var array<int, array<string, mixed>> */
    public array $samples = [];

    /** @var array<int, float> */
    private array $knots = [];

    /** @var array<int, array<string, mixed>> */
    private array $knotsAlong = [];

    /** @param array<string, mixed> $track */
    public function __construct(array $track)
    {
        $points = $track['points'];

        $this->traceRoad($track, $points);
        $this->sampleRoad($points);
        $this->setDirections($points);
    }

    /** @return array<string, mixed> */
    public function at(float $distance): array
    {
        $s = $this->wrap($distance, $this->length);
        $v = $s / $this->spacing;
        $i = min((int) floor($v), count($this->samples) - 1);
        $a = $this->samples[$i];
        $b = $this->samples[($i + 1) % count($this->samples)];
        $f = $v - $i;
        $sample = ['s' => $s, 'index' => $a['index'], 'loop' => null];

        if ($a['loop'] !== null) {
            $sample['loop'] = $this->mix($a['loop'], $b['loop'] ?? M_PI * 2, $f);
        }

        foreach (['x', 'y', 'z', 'width', 'dx', 'dz'] as $key) {
            $sample[$key] = $this->mix($a[$key], $b[$key], $f);
        }

        return $sample;
    }

    /** @return array<string, mixed> */
    public function nearest(float $x, float $z, float $h): array
    {
        $best = INF;
        $closest = $this->samples[0];

        foreach ($this->samples as $sample) {
            $dx = $x - $sample['x'];
            $dz = $z - $sample['z'];
            $dy = $h - $sample['y'];
            $distance = $dx * $dx + $dz * $dz + $dy * $dy;

            if ($distance < $best) {
                $best = $distance;
                $closest = $sample;
            }
        }

        $projection = ($x - $closest['x']) * $closest['dx'] + ($z - $closest['z']) * $closest['dz'];

        if ($closest['loop'] !== null) {
            $projection = $projection * cos($closest['loop']) + ($h - $closest['y']) * sin($closest['loop']);
        }

        return $this->at($closest['s'] + max(-$this->spacing, min($this->spacing, $projection)));
    }

    /**
     * @param  array<string, mixed>  $track
     * @param  array<int, array<string, mixed>>  $points
     */
    private function traceRoad(array $track, array $points): void
    {
        $n = count($points);

        for ($k = 0; $k < $n; $k++) {
            $i = ((int) $track['start'] + $k) % $n;
            $a = $points[($i - 1 + $n) % $n];
            $b = $points[$i];
            $c = $points[($i + 1) % $n];
            $d = $points[($i + 2) % $n];
            $length = $this->distance($b, $c);
            $w0 = $b['w'] ?? $track['width'];
            $w1 = $c['w'] ?? $track['width'];

            $this->add($b['x'], $b['h'], $b['z'], $w0, $i);
            $this->knots[$i] = $this->length;

            $t0 = (($b['sharp'] ?? false) ? 0.15 : 1) * $length / max(1, $length + $this->distance($a, $b));
            $t1 = (($c['sharp'] ?? false) ? 0.15 : 1) * $length / max(1, $length + $this->distance($c, $d));

            if (($b['type'] ?? null) === 'loop' && $length >= TrackInspector::$limits['loopSpan'] && (float) $b['h'] === (float) $c['h']) {
                $dx = ($c['x'] - $b['x']) / $length;
                $dz = ($c['z'] - $b['z']) / $length;
                $half = $length * 0.5;
                $shift = 0.5 * ($w0 + $w1) + 7;
                $steps = (int) ceil($half);

                $append = function (float $run, float $side, float $height, ?float $angle = null) use ($b, $dx, $dz, $w0, $w1, $length, $i) {
                    $this->add($b['x'] + $dx * $run - $dz * $side, $b['h'] + $height, $b['z'] + $dz * $run + $dx * $side, $this->mix($w0, $w1, $run / $length), $i, $angle);
                };

                for ($j = 1; $j < $steps; $j++) {
                    $t = $j / $steps;
                    $steer = $t0 * (($c['z'] - $a['z']) * $dx - ($c['x'] - $a['x']) * $dz) * $t * (1 - $t) ** 2 * 0.5;
                    $append($t * $half, $steer, 0);
                }

                for ($j = 0; $j <= 230; $j++) {
                    $angle = M_PI * 2 * $j / 230;
                    $append($half + 22 * sin($angle), $shift * (1 - cos($angle * 0.5)) * 0.5, 22 * (1 - cos($angle)), $angle);
                }

                for ($j = 1; $j < $steps; $j++) {
                    $t = $j / $steps;
                    $steer = $t1 * (($d['z'] - $b['z']) * $dx - ($d['x'] - $b['x']) * $dz) * $t * $t * ($t - 1) * 0.5;
                    $append($half * (1 + $t), $shift * (1 - $t * $t * (3 - 2 * $t)) + $steer, 0);
                }

                continue;
            }

            $steps = max(16, (int) ceil($length));

            for ($j = 1; $j < $steps; $j++) {
                $t = $j / $steps;
                $u = 1 - $t;
                $e = $t * $t * (3 - 2 * $t);
                $hermite = fn (string $f) => $this->mix($b[$f], $c[$f], $e)
                    + $t * $u * ($u * $t0 * ($c[$f] - $a[$f]) - $t * $t1 * ($d[$f] - $b[$f]));

                $this->add($hermite('x'), $this->mix($b['h'], $c['h'], $e), $hermite('z'), $this->mix($w0, $w1, $e), $i);
            }
        }

        $first = $this->knotsAlong[0];
        $last = $this->knotsAlong[count($this->knotsAlong) - 1];
        $this->length += $this->span($first['x'] - $last['x'], $first['z'] - $last['z'], $first['y'] - $last['y']);
        $this->knotsAlong[] = [...$first, 's' => $this->length];
    }

    private function add(float $x, float $y, float $z, float $width, int $index, ?float $loop = null): void
    {
        if ($this->knotsAlong !== []) {
            $previous = $this->knotsAlong[count($this->knotsAlong) - 1];
            $this->length += $this->span($x - $previous['x'], $z - $previous['z'], $y - $previous['y']);
        }

        $this->knotsAlong[] = ['x' => $x, 'y' => $y, 'z' => $z, 's' => $this->length, 'index' => $index, 'width' => $width, 'loop' => $loop];
    }

    /** @param array<int, array<string, mixed>> $points */
    private function sampleRoad(array $points): void
    {
        $count = max(16, (int) ceil($this->length / 1.7));
        $this->spacing = $this->length / $count;
        $j = 0;

        for ($i = 0; $i < $count; $i++) {
            $s = $i * $this->spacing;

            while ($j + 2 < count($this->knotsAlong) && $this->knotsAlong[$j + 1]['s'] <= $s) {
                $j++;
            }

            $from = $this->knotsAlong[$j];
            $to = $this->knotsAlong[$j + 1];
            $f = ($s - $from['s']) / max($to['s'] - $from['s'], 0.0001);
            $loop = $from['loop'] !== null && $to['loop'] !== null ? $this->mix($from['loop'], $to['loop'], $f) : null;
            $y = $this->mix($from['y'], $to['y'], $f);

            if ($loop === null && ($points[$from['index']]['type'] ?? null) === 'jump') {
                $left = $this->wrap($this->knots[($from['index'] + 1) % count($points)] - $s, $this->length);
                $y += 1.9 * max(0, min(1, 1 - $left / 12)) ** 1.45;
            }

            $this->samples[] = [
                'x' => $this->mix($from['x'], $to['x'], $f),
                'y' => $y,
                'z' => $this->mix($from['z'], $to['z'], $f),
                'width' => $this->mix($from['width'], $to['width'], $f),
                'loop' => $loop,
                'index' => $from['index'],
                's' => $s,
                'dx' => 0.0,
                'dz' => 0.0,
            ];
        }
    }

    /** @param array<int, array<string, mixed>> $points */
    private function setDirections(array $points): void
    {
        $count = count($this->samples);

        foreach ($this->samples as $i => $sample) {
            $from = $this->samples[($i - 1 + $count) % $count];
            $to = $this->samples[($i + 1) % $count];
            $length = max(0.001, $this->distance($from, $to));

            if ($sample['loop'] !== null) {
                $from = $points[$sample['index']];
                $to = $points[($sample['index'] + 1) % count($points)];
                $length = $this->distance($from, $to);
            }

            $this->samples[$i]['dx'] = ($to['x'] - $from['x']) / $length;
            $this->samples[$i]['dz'] = ($to['z'] - $from['z']) / $length;
        }
    }

    /**
     * @param  array<string, mixed>  $a
     * @param  array<string, mixed>  $b
     */
    private function distance(array $a, array $b): float
    {
        return hypot($a['x'] - $b['x'], $a['z'] - $b['z']);
    }

    private function span(float $x, float $z, float $y): float
    {
        return sqrt($x * $x + $z * $z + $y * $y);
    }

    private function mix(float $a, float $b, float $f): float
    {
        return $a + ($b - $a) * $f;
    }

    private function wrap(float $a, float $n): float
    {
        return fmod(fmod($a, $n) + $n, $n);
    }
}
