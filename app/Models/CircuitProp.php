<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Unguarded;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

#[Unguarded]
class CircuitProp extends Model
{
    public $timestamps = false;

    /**
     * @param  array<string, mixed>  $prop
     * @return array<string, mixed>
     */
    public static function attributesFor(int $position, array $prop): array
    {
        return [
            'position' => $position,
            'kind' => $prop['kind'],
            'x' => $prop['x'],
            'z' => $prop['z'],
            'h' => $prop['h'],
            'yaw' => $prop['yaw'],
            'scale' => $prop['scale'],
        ];
    }

    /** @return BelongsTo<Circuit, $this> */
    public function circuit(): BelongsTo
    {
        return $this->belongsTo(Circuit::class);
    }

    /** @return array<string, mixed> */
    public function toProp(): array
    {
        return [
            'x' => $this->x,
            'z' => $this->z,
            'h' => $this->h,
            'kind' => $this->kind,
            'yaw' => $this->yaw,
            'scale' => $this->scale,
        ];
    }

    /** @return array<string, string> */
    protected function casts(): array
    {
        return ['x' => 'float', 'z' => 'float', 'h' => 'float', 'yaw' => 'float', 'scale' => 'float'];
    }
}
