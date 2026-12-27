<x-auth-layout title="Sign in">
    <form method="post" action="{{ route('login.store') }}">
        @csrf
        <x-auth-field name="email" label="Email" type="email" autocomplete="email" autofocus />
        <x-auth-field name="password" label="Password" type="password" autocomplete="current-password" />
        <button>Sign in</button>
    </form>
    <p>New driver? <a href="{{ route('register.create') }}">Create account</a></p>
</x-auth-layout>
