<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Attributes\Scope;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** The fastest verified lap of one driver on one revision of a publication. */
#[Fillable(['revision', 'user_id', 'ticks', 'achieved_at'])]
class RankedLap extends Model
{
    public $timestamps = false;

    /** @return BelongsTo<User, $this> */
    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    /**
     * What everyone may see of a lap. Never add ids or email addresses.
     *
     * @return array{
     *     rank: int,
     *     driver: string,
     *     ticks: int,
     *     current: bool
     * }
     */
    public function standing(int $rank, ?User $viewer): array
    {
        return [
            'rank' => $rank,
            'driver' => $this->user->name,
            'ticks' => $this->ticks,
            'current' => $this->user_id === $viewer?->id,
        ];
    }

    /** @param Builder<RankedLap> $query */
    #[Scope]
    protected function fastestFirst(Builder $query): void
    {
        $query->orderBy('ticks')->orderBy('achieved_at')->orderBy('id');
    }

    /** @param Builder<RankedLap> $query */
    #[Scope]
    protected function aheadOf(Builder $query, RankedLap $lap): void
    {
        $query->where(fn (Builder $query) => $query
            ->where('ticks', '<', $lap->ticks)
            ->orWhere(fn (Builder $query) => $query
                ->where('ticks', $lap->ticks)
                ->where('achieved_at', '<', $lap->achieved_at))
            ->orWhere(fn (Builder $query) => $query
                ->where('ticks', $lap->ticks)
                ->where('achieved_at', $lap->achieved_at)
                ->where('id', '<', $lap->id)));
    }

    /** @return array<string, string> */
    protected function casts(): array
    {
        return [
            'revision' => 'integer',
            'user_id' => 'integer',
            'ticks' => 'integer',
            'achieved_at' => 'datetime',
        ];
    }
}
