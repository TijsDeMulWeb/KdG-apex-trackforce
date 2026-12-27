<?php

namespace App\Exceptions;

use Illuminate\Http\JsonResponse;
use RuntimeException;

/** The verifier gave no usable verdict, so the lap does not count. */
class VerifierFailed extends RuntimeException
{
    public function render(): JsonResponse
    {
        return response()->json(['message' => 'The lap could not be checked. Try again later.'], 503);
    }
}
