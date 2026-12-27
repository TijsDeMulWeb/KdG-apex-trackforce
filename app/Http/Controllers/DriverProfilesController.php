<?php

namespace App\Http\Controllers;

use App\Actions\SaveDriverProfileAction;
use App\Http\Requests\UpdateDriverProfileRequest;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class DriverProfilesController extends Controller
{
    public function show(Request $request): JsonResponse
    {
        return response()->json($this->cloudSave($request->user()));
    }

    public function update(UpdateDriverProfileRequest $request, SaveDriverProfileAction $saveDriverProfile): JsonResponse
    {
        $user = $request->user();

        $saved = $saveDriverProfile->execute($user, $request->validated('revision'), $request->validated('progress'));

        if (! $saved) {
            return response()->json($this->cloudSave($user), 409);
        }

        return response()->json(['driver' => $user->id, 'revision' => $request->validated('revision') + 1]);
    }

    /** @return array{
     *     driver: int,
     *     revision: int,
     *     progress: array<string, mixed>|null
     * } */
    private function cloudSave(User $user): array
    {
        return $user->getConnection()->transaction(function () use ($user) {
            $profile = $user->driverProfile()
                ->stored()
                ->with(['cars', 'careerResults', 'personalBests'])
                ->first();

            return [
                'driver' => $user->id,
                'revision' => $profile->revision ?? 0,
                'progress' => $profile?->progress(),
            ];
        });
    }
}
