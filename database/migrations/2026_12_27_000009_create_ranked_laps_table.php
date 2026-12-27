<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('ranked_laps', function (Blueprint $table) {
            $table->id();
            $table->foreignId('circuit_publication_id')->constrained()->cascadeOnDelete();
            $table->unsignedInteger('revision');
            $table->foreignId('user_id')->index()->constrained()->cascadeOnDelete();
            $table->unsignedInteger('ticks');
            $table->timestamp('achieved_at');

            $table->unique(['circuit_publication_id', 'revision', 'user_id']);
            $table->index(['circuit_publication_id', 'revision', 'ticks', 'achieved_at'], 'ranked_laps_leaderboard_index');
        });
    }
};
