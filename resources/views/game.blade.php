<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta
      name="viewport"
      content="width=device-width, initial-scale=1, user-scalable=no, viewport-fit=cover"
    />
    <title>APEX — Trackforge</title>
    <meta name="theme-color" content="#101116" />
    <style>
      body {
        margin: 0;
        background: #0b0d12;
        color: #fff;
      }
      #loading {
        position: fixed;
        inset: 0;
        display: grid;
        place-content: center;
        background: #0c0e13;
        font:
          italic 900 34px Arial,
          sans-serif;
        z-index: 20;
        text-align: center;
        transition: opacity 0.32s;
      }
      #loading::after {
        content: '';
        margin-top: 20px;
        height: 3px;
        background: linear-gradient(90deg, transparent, #ff5016, transparent);
        animation: load 1s infinite alternate;
      }
      @keyframes load {
        from {
          transform: translateX(-20%);
        }
        to {
          transform: translateX(20%);
        }
      }
    </style>
    @vite('src/main.ts')
  </head>
  <body>
    <canvas id="view"></canvas>
    <div id="ui"></div>
    <div id="toast" role="status"></div>
    <div id="loading">APEX &nbsp; / &nbsp; TRACKFORGE</div>
    @isset($withdrawn)
      <div id="withdrawn" hidden></div>
    @endisset
    @isset($publication)
      <div id="publication" data-content="{{ json_encode($publication) }}" hidden></div>
    @endisset
    @auth
      <div
        id="session"
        data-id="{{ auth()->id() }}"
        data-name="{{ auth()->user()->name }}"
        data-load-url="{{ route('driverProfile.show') }}"
        data-save-url="{{ route('driverProfile.update') }}"
        data-circuits-url="{{ route('circuits.index') }}"
        data-circuit-url="{{ route('circuits.show', ['circuit' => '__id__']) }}"
        data-publish-url="{{ route('publications.store', ['circuit' => '__id__']) }}"
        data-publication-url="{{ route('publications.destroy', ['publication' => '__token__']) }}"
        data-csrf="{{ csrf_token() }}"
        data-community-url="{{ route('community.index') }}"
        hidden
      ></div>
      <form id="logout" method="post" action="{{ route('logout.destroy') }}" hidden>@csrf</form>
    @else
      <div
        id="session"
        data-login-url="{{ route('launcher.redirect') }}"
        data-email-login-url="{{ route('login.create') }}"
        data-register-url="{{ route('register.create') }}"
        data-community-url="{{ route('community.index') }}"
        hidden
      ></div>
    @endauth
  </body>
</html>
