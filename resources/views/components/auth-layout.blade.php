@props(['title'])

<!doctype html>
<html lang="en">
    <head>
        <meta charset="UTF-8">
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
        <meta name="theme-color" content="#101116">
        <title>{{ $title }} · APEX Trackforge</title>
        @vite('src/account/auth.css')
    </head>
    <body>
        <main>
            <p class="brand">APEX <span>TRACKFORGE</span></p>
            <h1>{{ $title }}</h1>
            {{ $slot }}
            <a class="back" href="{{ route('game.index') }}">Back to the game</a>
        </main>
    </body>
</html>
