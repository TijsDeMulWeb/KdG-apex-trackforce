<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Attributes\Scope;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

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
