<?php

namespace App\Http\Controllers;

use App\Actions\CreateCircuitAction;
use App\Actions\UpdateCircuitAction;
use App\Http\Requests\StoreCircuitRequest;
use App\Http\Requests\UpdateCircuitRequest;
use App\Models\Circuit;
use App\Models\CircuitPublication;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class CircuitsController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        return response()->json([
            'driver' => $request->user()->id,
            'circuits' => Circuit::ownedBy($request->user())->orderBy('id')->get(['id', 'revision', 'name']),
            'publications' => CircuitPublication::ownedBy($request->user())
                ->with('snapshot')
                ->orderBy('id')
                ->get()
                ->map(fn (CircuitPublication $publication) => $publication->summary()),
        ]);
    }

    public function store(StoreCircuitRequest $request, CreateCircuitAction $createCircuit): JsonResponse
    {
        $circuit = $createCircuit->execute($request->user(), $request->input('track'));

        return $this->circuitResponse($request, $circuit, 201);
    }

    public function show(Request $request, Circuit $circuit): JsonResponse
    {
        return $this->circuitResponse($request, $circuit);
    }

    public function update(UpdateCircuitRequest $request, Circuit $circuit, UpdateCircuitAction $updateCircuit): JsonResponse
    {
        $saved = $updateCircuit->execute($circuit, $request->validated('revision'), $request->input('track'));

        return $this->circuitResponse($request, $circuit, $saved ? 200 : 409);
    }

    public function destroy(Request $request, Circuit $circuit): JsonResponse
    {
        $circuit->delete();

        return response()->json(['driver' => $request->user()->id]);
    }

    private function circuitResponse(Request $request, Circuit $circuit, int $status = 200): JsonResponse
    {
        $stored = $circuit->getConnection()->transaction(function () use ($circuit) {
            $circuit->refresh()->load(['points', 'props']);

            return ['id' => $circuit->id, 'revision' => $circuit->revision, 'track' => $circuit->toTrack()];
        });

        return response()->json(['driver' => $request->user()->id, 'circuit' => $stored], $status);
    }
}
