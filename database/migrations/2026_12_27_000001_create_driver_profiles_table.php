<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('driver_profiles', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->unique()->constrained()->cascadeOnDelete();
            $table->unsignedInteger('revision')->default(0);
            $table->unsignedInteger('credits')->default(0);
            $table->unsignedInteger('xp')->default(0);
            $table->unsignedTinyInteger('selected_car')->default(0);
            $table->timestamps();
        });
    }
};
