<?php

use function Pest\Laravel\get;

it('serves the game mount points to guests', function () {
    $this->withoutVite();

    get(route('game.index'))
        ->assertOk()
        ->assertViewIs('game')
        ->assertSee(['id="view"', 'id="ui"', 'id="toast"', 'id="loading"'], false);
});
