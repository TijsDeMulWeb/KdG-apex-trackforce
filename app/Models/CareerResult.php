<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

#[Fillable(['event', 'position'])]
class CareerResult extends Model
{
    public $timestamps = false;

    /** @return BelongsTo<DriverProfile, $this> */
    public function driverProfile(): BelongsTo
    {
        return $this->belongsTo(DriverProfile::class);
    }

    /** @return array<string, string> */
    protected function casts(): array
    {
        return ['event' => 'integer', 'position' => 'integer'];
    }
}
