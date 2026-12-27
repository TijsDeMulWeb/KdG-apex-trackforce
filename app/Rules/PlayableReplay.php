<?php

namespace App\Rules;

use App\Racing\LapReplay;
use Closure;
use Illuminate\Contracts\Validation\ValidationRule;

class PlayableReplay implements ValidationRule
{
    public function validate(string $attribute, mixed $value, Closure $fail): void
    {
        if (LapReplay::ticks($value) !== null) {
            return;
        }

        $fail('The recorded lap is not valid.');
    }
}
