<?php

namespace App\Http\Controllers;

use App\Actions\RankLapAction;
use App\Http\Requests\StoreRankedLapRequest;
use App\Models\CircuitPublication;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class RankedLapsController extends Controller
{
    public function index(Request $request, CircuitPublication $publication): JsonResponse
    {
        return response()->json($publication->standings($request->user()));
    }

    public function store(StoreRankedLapRequest $request, CircuitPublication $publication, RankLapAction $rankLap): JsonResponse
    {
        $lap = $rankLap->execute($publication, $request->user(), $request->validated('revision'), $request->validated('replay'));

        if ($lap === null) {
            return response()->json(['message' => 'This circuit was republished or removed.'], 409);
        }

        return response()->json($publication->standings($request->user()), $lap->wasRecentlyCreated ? 201 : 200);
    }
}
