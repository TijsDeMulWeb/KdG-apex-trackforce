<?php

namespace App\Racing;

readonly class VerifiedLap
{
    public function __construct(
        public int $ticks,
        public float $seconds,
    ) {}
}
