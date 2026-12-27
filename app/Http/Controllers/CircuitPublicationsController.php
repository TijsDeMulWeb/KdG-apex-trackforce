<?php

namespace App\Http\Controllers;

use App\Actions\PublishCircuitAction;
use App\Actions\UnpublishCircuitAction;
use App\Http\Requests\StorePublicationRequest;
use App\Models\Circuit;
use App\Models\CircuitPublication;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\View\View;

class CircuitPublicationsController extends Controller
{
    public function store(StorePublicationRequest $request, Circuit $circuit, PublishCircuitAction $publishCircuit): JsonResponse
    {
        $publication = $publishCircuit->execute($circuit, $request->validated('revision'), $request->validated('replay'));

        if ($publication === null) {
            return response()->json(['driver' => $request->user()->id], 409);
        }

        return response()->json(['driver' => $request->user()->id, 'publication' => $publication->summary()], 201);
    }

    public function show(Request $request, CircuitPublication $publication): View|JsonResponse
    {
        $shared = [
            'seconds' => $publication->seconds,
            'track' => $publication->snapshot->toTrack(),
            'revision' => $publication->revision,
            'standingsUrl' => route('rankedLaps.index', $publication),
            'rankUrl' => route('rankedLaps.store', $publication),
        ];

        if ($request->wantsJson()) {
            return response()->json([...$publication->card(), ...$shared]);
        }

        return view('game', ['publication' => $shared]);
    }

    public function destroy(Request $request, CircuitPublication $publication, UnpublishCircuitAction $unpublishCircuit): JsonResponse
    {
        $unpublishCircuit->execute($publication);

        return response()->json(['driver' => $request->user()->id]);
    }
}
