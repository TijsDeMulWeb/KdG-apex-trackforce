<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Attributes\Scope;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;

#[Fillable(['revision', 'name', 'biome', 'weather', 'hour', 'surface', 'width', 'walls', 'scenery', 'terrain', 'start'])]
class Circuit extends Model
{
    /** @var array<int, string> */
    public static array $settings = ['name', 'biome', 'weather', 'hour', 'surface', 'width', 'walls', 'scenery', 'terrain', 'start'];

    /** @return BelongsTo<User, $this> */
    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    /** @return HasMany<CircuitPoint, $this> */
    public function points(): HasMany
    {
        return $this->hasMany(CircuitPoint::class)->orderBy('position');
    }

    /** @return HasMany<CircuitProp, $this> */
    public function props(): HasMany
    {
        return $this->hasMany(CircuitProp::class)->orderBy('position');
    }

    /** @return HasOne<CircuitPublication, $this> */
    public function publication(): HasOne
    {
        return $this->hasOne(CircuitPublication::class);
    }

    /** @param array<string, mixed> $track */
    public function replaceRows(array $track): void
    {
        $this->points()->delete();
        $this->props()->delete();

        foreach ($track['points'] as $position => $point) {
            $this->points()->create(CircuitPoint::attributesFor($position, $point));
        }

        foreach ($track['props'] as $position => $prop) {
            $this->props()->create(CircuitProp::attributesFor($position, $prop));
        }
    }

    /**
     * The circuit in the shape and key order of canonicalTrack in the game.
     *
     * @return array<string, mixed>
     */
    public function toTrack(): array
    {
        return [
            'name' => $this->name,
            'biome' => $this->biome,
            'weather' => $this->weather,
            'hour' => $this->hour,
            'surface' => $this->surface,
            'width' => $this->width,
            'walls' => $this->walls,
            'scenery' => $this->scenery,
            'terrain' => $this->terrain,
            'points' => $this->points->map(fn (CircuitPoint $point) => $point->toNode())->all(),
            'props' => $this->props->map(fn (CircuitProp $prop) => $prop->toProp())->all(),
            'start' => $this->start,
        ];
    }

    /** @param Builder<Circuit> $query */
    #[Scope]
    protected function ownedBy(Builder $query, User $user): void
    {
        $query->whereBelongsTo($user);
    }

    /** @return array<string, string> */
    protected function casts(): array
    {
        return [
            'revision' => 'integer',
            'hour' => 'float',
            'width' => 'float',
            'walls' => 'boolean',
            'scenery' => 'float',
            'terrain' => 'float',
            'start' => 'integer',
        ];
    }
}
