<?php

namespace App\Http\Requests;

use App\Models\DriverProfile;
use App\Models\GarageCar;
use Illuminate\Foundation\Http\FormRequest;

class UpdateDriverProfileRequest extends FormRequest
{
    public function authorize(): bool
    {
        return $this->user()->can('update', [DriverProfile::class, $this->integer('driver')]);
    }

    /** @return array<string, array<int, string>> */
    public function rules(): array
    {
        $rules = [
            'revision' => ['required', 'integer:strict', 'min:0'],
            'progress' => ['required', 'array'],
            'progress.credits' => ['required', 'integer:strict', 'between:0,1000000000'],
            'progress.xp' => ['required', 'integer:strict', 'between:0,1000000000'],
            'progress.car' => ['required', 'integer:strict', 'between:0,2'],
            'progress.cars' => ['required', 'array', 'list', 'size:3'],
            'progress.cars.*.paint' => ['required', 'integer:strict', 'between:0,7'],
            'progress.cars.*.rim' => ['required', 'integer:strict', 'between:0,3'],
            'progress.career' => ['required', 'array', 'list', 'size:5'],
            'progress.career.*' => ['required', 'integer:strict', 'between:0,8'],
            'progress.bests' => ['present', 'array', 'list', 'max:500'],
            'progress.bests.*.track' => ['required', 'string', 'max:64', 'distinct:strict'],
            'progress.bests.*.time' => ['required', 'numeric:strict', 'gt:0', 'max:86400'],
        ];

        foreach (GarageCar::$parts as $part) {
            $rules["progress.cars.*.parts.{$part}"] = ['required', 'integer:strict', 'between:0,3'];
        }

        foreach (GarageCar::$damageZones as $zone) {
            $rules["progress.cars.*.damage.{$zone}"] = ['required', 'numeric:strict', 'between:0,1'];
        }

        return $rules;
    }
}
