<?php

namespace App\Http\Requests;

use App\Models\Circuit;
use App\Rules\DrivableTrack;
use Illuminate\Foundation\Http\FormRequest;

class StoreCircuitRequest extends FormRequest
{
    public function authorize(): bool
    {
        return $this->user()->can('create', [Circuit::class, $this->integer('driver')]);
    }

    /** @return array<string, array<int, mixed>> */
    public function rules(): array
    {
        return [
            'track' => ['bail', 'required', 'array', new DrivableTrack],
        ];
    }
}
