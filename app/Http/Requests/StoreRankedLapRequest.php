<?php

namespace App\Http\Requests;

use App\Models\RankedLap;
use App\Rules\PlayableReplay;
use Illuminate\Foundation\Http\FormRequest;

class StoreRankedLapRequest extends FormRequest
{
    public function authorize(): bool
    {
        return $this->user()->can('create', [RankedLap::class, $this->integer('driver')]);
    }

    /** @return array<string, array<int, mixed>> */
    public function rules(): array
    {
        return [
            'revision' => ['required', 'integer:strict', 'min:1'],
            'replay' => ['bail', 'required', 'string', new PlayableReplay],
        ];
    }
}
