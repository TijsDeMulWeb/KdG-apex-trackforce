<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Attributes\Scope;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

#[Fillable(['revision', 'credits', 'xp', 'selected_car'])]
class DriverProfile extends Model
{
    /** @return BelongsTo<User, $this> */
    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    /** @return HasMany<GarageCar, $this> */
    public function cars(): HasMany
    {
        return $this->hasMany(GarageCar::class)->orderBy('car');
    }

    /** @return HasMany<CareerResult, $this> */
    public function careerResults(): HasMany
    {
        return $this->hasMany(CareerResult::class);
    }

    /** @return HasMany<PersonalBest, $this> */
    public function personalBests(): HasMany
    {
        return $this->hasMany(PersonalBest::class)->orderBy('id');
    }

    /** @return array<string, mixed> */
    public function progress(): array
    {
        $places = $this->careerResults->pluck('position', 'event');

        return [
            'credits' => $this->credits,
            'xp' => $this->xp,
            'car' => $this->selected_car,
            'cars' => $this->cars->map(fn (GarageCar $car) => $car->setup())->all(),
            'career' => array_map(fn (int $event) => $places->get($event, 0), range(0, 4)),
            'bests' => $this->personalBests
                ->map(fn (PersonalBest $best) => ['track' => $best->track, 'time' => $best->seconds])
                ->all(),
        ];
    }

    /** @param Builder<DriverProfile> $query */
    #[Scope]
    protected function stored(Builder $query): void
    {
        $query->where('revision', '>', 0);
    }

    /** @return array<string, string> */
    protected function casts(): array
    {
        return [
            'revision' => 'integer',
            'credits' => 'integer',
            'xp' => 'integer',
            'selected_car' => 'integer',
        ];
    }
}
