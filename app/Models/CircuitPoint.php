<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Unguarded;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

#[Unguarded]
class CircuitPoint extends Model
{
    public $timestamps = false;

    /**
     * @param  array<string, mixed>  $point
     * @return array<string, mixed>
     */
    public static function attributesFor(int $position, array $point): array
    {
        return [
            'position' => $position,
            'x' => $point['x'],
            'z' => $point['z'],
            'h' => $point['h'],
            'width' => $point['w'] ?? null,
            'sharp' => $point['sharp'] ?? null,
            'type' => $point['type'] ?? null,
        ];
    }

    /** @return BelongsTo<Circuit, $this> */
    public function circuit(): BelongsTo
    {
        return $this->belongsTo(Circuit::class);
    }

    /** @return array<string, mixed> */
    public function toNode(): array
    {
        $optional = array_filter(
            ['w' => $this->width, 'sharp' => $this->sharp, 'type' => $this->type],
            fn (mixed $value) => $value !== null,
        );

        return ['x' => $this->x, 'z' => $this->z, 'h' => $this->h, ...$optional];
    }

    /** @return array<string, string> */
    protected function casts(): array
    {
        return ['x' => 'float', 'z' => 'float', 'h' => 'float', 'width' => 'float', 'sharp' => 'boolean'];
    }
}
