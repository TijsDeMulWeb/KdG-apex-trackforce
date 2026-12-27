<?php

namespace App\Actions;

use App\Models\User;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;

class SyncLauncherBadges
{
    public function __construct(private LauncherBadgeProgress $progress) {}

    public function execute(User $user): void
    {
        $key = 'launcher:'.config('services.launcher.client_id').":{$user->launcher_id}";

        try {
            // Serialize updates and refresh token rotation across tabs.
            Cache::lock("{$key}:lock", 60)->block(5, function () use ($key, $user) {
                $user->refresh();
                if (! $user->launcher_token) {
                    return;
                }

                $sent = Cache::get($key, []);
                $refreshed = false;

                foreach ($this->progress->forPlayer($user) as $badge => $value) {
                    if ($value <= ($sent[$badge] ?? 0)) {
                        continue;
                    }

                    $response = $this->send($user, $badge, $value);

                    if ($response->unauthorized() && ! $refreshed) {
                        if (! $this->refreshToken($user)) {
                            return;
                        }

                        $refreshed = true;
                        $response = $this->send($user, $badge, $value);
                    }

                    if ($response->successful()) {
                        $sent[$badge] = $value;
                        Cache::put($key, $sent, now()->addDays(30));

                        continue;
                    }

                    Log::warning('Launcher rejected badge progress', ['badge' => $badge, 'status' => $response->status()]);

                    if (! $response->notFound()) {
                        return;
                    }
                }
            });
        } catch (ConnectionException) {
            Log::warning('Launcher unavailable. Badge progress will retry on the next sync.');
        }
    }

    private function client(): PendingRequest
    {
        return Http::baseUrl(config('services.launcher.url'))->acceptJson()->connectTimeout(2)->timeout(3)->withoutRedirecting();
    }

    private function send(User $user, string $badge, int $value): Response
    {
        return $this->client()->withToken($user->launcher_token)->put("api/badges/{$badge}", ['progress' => $value]);
    }

    private function refreshToken(User $user): bool
    {
        if (! $user->launcher_refresh_token) {
            return false;
        }

        $response = $this->client()->asForm()->post('oauth/token', [
            'grant_type' => 'refresh_token',
            'client_id' => config('services.launcher.client_id'),
            'refresh_token' => $user->launcher_refresh_token,
        ]);

        if (! $response->successful() || blank($response->json('access_token'))) {
            return false;
        }

        $user->launcher_token = $response->json('access_token');
        $user->launcher_refresh_token = $response->json('refresh_token') ?? $user->launcher_refresh_token;
        $user->save();

        return true;
    }
}
