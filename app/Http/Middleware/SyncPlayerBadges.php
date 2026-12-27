<?php

namespace App\Http\Middleware;

use App\Actions\SyncLauncherBadges;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

use function Illuminate\Support\defer;

class SyncPlayerBadges
{
    public function handle(Request $request, Closure $next): Response
    {
        $response = $next($request);
        $user = $request->user();

        if ($response->isSuccessful() && $user?->launcher_id) {
            defer(fn () => app(SyncLauncherBadges::class)->execute($user));
        }

        return $response;
    }
}
