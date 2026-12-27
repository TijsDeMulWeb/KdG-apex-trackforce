<?php

namespace App\Http\Requests;

use App\Rules\DrivableTrack;
use Illuminate\Foundation\Http\FormRequest;

class UpdateCircuitRequest extends FormRequest
{
    public function authorize(): bool
    {
        return $this->user()->can('update', [$this->route('circuit'), $this->integer('driver')]);
    }

    /** @return array<string, array<int, mixed>> */
    public function rules(): array
    {
        return [
            'revision' => ['required', 'integer:strict', 'min:1'],
            'track' => ['bail', 'required', 'array', new DrivableTrack],
        ];
    }
}
