<?php

namespace App\Http\Controllers;

use App\Http\Requests\IndexCommunityCircuitsRequest;
use App\Models\CircuitPublication;
use Illuminate\Http\JsonResponse;

class CommunityCircuitsController extends Controller
{
    public function index(IndexCommunityCircuitsRequest $request): JsonResponse
    {
        $publications = CircuitPublication::titled($request->validated('search') ?? '')
            ->with(['user:id,name', 'snapshot:id,name,width,start', 'snapshot.points'])
            ->latest('updated_at')
            ->latest('id')
            ->paginate(12);

        return response()->json([
            'publications' => collect($publications->items())->map(fn (CircuitPublication $publication) => $publication->card()),
            'page' => $publications->currentPage(),
            'lastPage' => $publications->lastPage(),
        ]);
    }
}
