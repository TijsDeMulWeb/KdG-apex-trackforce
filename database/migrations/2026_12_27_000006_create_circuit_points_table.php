<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('circuit_points', function (Blueprint $table) {
            $table->id();
            $table->foreignId('circuit_id')->constrained()->cascadeOnDelete();
            $table->unsignedSmallInteger('position');
            $table->double('x');
            $table->double('z');
            $table->double('h');
            $table->double('width')->nullable();
            $table->boolean('sharp')->nullable();
            $table->string('type', 8)->nullable();

            $table->unique(['circuit_id', 'position']);
        });
    }
};
