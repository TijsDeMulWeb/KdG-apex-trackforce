<?php

namespace App\Rules;

use App\Circuits\TrackInspector;
use Closure;
use Illuminate\Contracts\Validation\ValidationRule;

class DrivableTrack implements ValidationRule
{
    public function validate(string $attribute, mixed $value, Closure $fail): void
    {
        $problem = (new TrackInspector)->problem($value);

        if ($problem === '') {
            return;
        }

        $fail($problem);
    }
}
