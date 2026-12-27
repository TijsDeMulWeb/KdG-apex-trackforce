<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('garage_cars', function (Blueprint $table) {
            $table->id();
            $table->foreignId('driver_profile_id')->constrained()->cascadeOnDelete();
            $table->unsignedTinyInteger('car');
            $table->unsignedTinyInteger('paint');
            $table->unsignedTinyInteger('rim');

            foreach (['engine', 'turbo', 'tires', 'gearbox', 'brakes', 'suspension', 'nitro'] as $part) {
                $table->unsignedTinyInteger("part_{$part}");
            }

            foreach (['body', 'engine', 'tires', 'suspension', 'front', 'rear', 'left', 'right', 'tirefl', 'tirefr', 'tirerl', 'tirerr', 'springfl', 'springfr', 'springrl', 'springrr'] as $zone) {
                $table->double("damage_{$zone}");
            }

            $table->unique(['driver_profile_id', 'car']);
        });
    }
};
