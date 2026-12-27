<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('circuit_publications', function (Blueprint $table) {
            $table->id();
            $table->string('token', 20)->unique();
            $table->foreignId('user_id')->index()->constrained()->cascadeOnDelete();
            $table->foreignId('circuit_id')->nullable()->unique()->constrained()->nullOnDelete();
            $table->foreignId('snapshot_id')->unique()->constrained('circuits');
            $table->unsignedInteger('revision');
            $table->double('seconds');
            $table->timestamps();
        });
    }
};
