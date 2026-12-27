<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Unguarded;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

#[Unguarded]
class GarageCar extends Model
{
    public $timestamps = false;

    /** @var array<int, string> */
    public static array $parts = ['engine', 'turbo', 'tires', 'gearbox', 'brakes', 'suspension', 'nitro'];

    /** @var array<int, string> */
    public static array $damageZones = [
        'body', 'engine', 'tires', 'suspension', 'front', 'rear', 'left', 'right',
        'tireFL', 'tireFR', 'tireRL', 'tireRR', 'springFL', 'springFR', 'springRL', 'springRR',
    ];

    /**
     * @param  array<string, mixed>  $setup
     * @return array<string, int|float>
     */
    public static function attributesFor(int $car, array $setup): array
    {
        $attributes = ['car' => $car, 'paint' => $setup['paint'], 'rim' => $setup['rim']];

        foreach (self::$parts as $part) {
            $attributes["part_{$part}"] = $setup['parts'][$part];
        }

        foreach (self::$damageZones as $zone) {
            $attributes[self::damageColumn($zone)] = $setup['damage'][$zone];
        }

        return $attributes;
    }

    /** @return BelongsTo<DriverProfile, $this> */
    public function driverProfile(): BelongsTo
    {
        return $this->belongsTo(DriverProfile::class);
    }

    /** @return array<string, mixed> */
    public function setup(): array
    {
        $parts = [];
        $damage = [];

        foreach (self::$parts as $part) {
            $parts[$part] = (int) $this->getAttribute("part_{$part}");
        }

        foreach (self::$damageZones as $zone) {
            $damage[$zone] = (float) $this->getAttribute(self::damageColumn($zone));
        }

        return [
            'paint' => (int) $this->paint,
            'rim' => (int) $this->rim,
            'parts' => $parts,
            'damage' => $damage,
        ];
    }

    private static function damageColumn(string $zone): string
    {
        return 'damage_'.strtolower($zone);
    }
}
