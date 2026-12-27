<?php

namespace App\Models;

use App\Circuits\Course;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Attributes\Scope;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * A public link to the tested copy of a circuit. The snapshot is a circuit without an owner,
 * so no policy lets anyone edit it and it never shows up in a library.
 */
#[Fillable(['token', 'revision', 'seconds'])]
class CircuitPublication extends Model
{
    /** @return BelongsTo<User, $this> */
    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    /** @return BelongsTo<Circuit, $this> */
    public function circuit(): BelongsTo
    {
        return $this->belongsTo(Circuit::class);
    }

    /** @return BelongsTo<Circuit, $this> */
    public function snapshot(): BelongsTo
    {
        return $this->belongsTo(Circuit::class, 'snapshot_id');
    }

    /** @return HasMany<RankedLap, $this> */
    public function rankedLaps(): HasMany
    {
        return $this->hasMany(RankedLap::class);
    }

    public function getRouteKeyName(): string
    {
        return 'token';
    }

    /** @return array{
     *     token: string,
     *     circuit: ?int,
     *     revision: int,
     *     name: string,
     *     seconds: float,
     *     url: string
     * } */
    public function summary(): array
    {
        return [
            'token' => $this->token,
            'circuit' => $this->circuit_id,
            'revision' => $this->revision,
            'name' => $this->snapshot->name,
            'seconds' => $this->seconds,
            'url' => route('publications.show', $this),
        ];
    }

    /**
     * Everything a stranger may see. The layout holds what the game needs to draw the road.
     *
     * @return array{
     *     title: string,
     *     driver: string,
     *     length: int,
     *     seconds: float,
     *     layout: array<string, mixed>,
     *     url: string
     * }
     */
    public function card(): array
    {
        $layout = [
            'width' => $this->snapshot->width,
            'start' => $this->snapshot->start,
            'points' => $this->snapshot->points->map(fn (CircuitPoint $point) => $point->toNode())->all(),
        ];

        return [
            'title' => $this->snapshot->name,
            'driver' => $this->user->name,
            'length' => (int) round((new Course($layout))->length),
            'seconds' => $this->seconds,
            'layout' => $layout,
            'url' => route('publications.show', $this),
        ];
    }

    /** @param Builder<CircuitPublication> $query */
    #[Scope]
    protected function titled(Builder $query, string $search): void
    {
        if ($search === '') {
            return;
        }

        $literal = str_replace(['!', '%', '_'], ['!!', '!%', '!_'], $search);

        $query->whereHas('snapshot', fn (Builder $snapshot) => $snapshot->whereRaw("name like ? escape '!'", ["%{$literal}%"]));
    }

    /**
     * The top ten of the published revision, and where the viewer stands.
     *
     * @return array{
     *     revision: int,
     *     laps: array<int, array<string, mixed>>,
     *     own: ?array<string, mixed>
     * }
     */
    public function standings(?User $viewer): array
    {
        $board = $this->rankedLaps()->where('revision', $this->revision)->with('user:id,name');

        $leaders = $board->clone()->fastestFirst()->limit(10)->get();

        $own = $viewer ? $board->clone()->whereBelongsTo($viewer)->first() : null;

        return [
            'revision' => $this->revision,
            'laps' => $leaders->map(fn (RankedLap $lap, int $index) => $lap->standing($index + 1, $viewer))->all(),
            'own' => $own?->standing($board->clone()->aheadOf($own)->count() + 1, $viewer),
        ];
    }

    /** @param Builder<CircuitPublication> $query */
    #[Scope]
    protected function ownedBy(Builder $query, User $user): void
    {
        $query->whereBelongsTo($user);
    }

    /** @return array<string, string> */
    protected function casts(): array
    {
        return ['circuit_id' => 'integer', 'revision' => 'integer', 'seconds' => 'float'];
    }
}
