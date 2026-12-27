<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('circuits', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->nullable()->index()->constrained()->cascadeOnDelete();
            $table->unsignedInteger('revision')->default(1);
            $table->string('name', 32);
            $table->string('biome', 16);
            $table->string('weather', 8);
            $table->double('hour');
            $table->string('surface', 16);
            $table->double('width');
            $table->boolean('walls');
            $table->double('scenery');
            $table->double('terrain');
            $table->unsignedTinyInteger('start');
            $table->timestamps();
        });
    }
};
