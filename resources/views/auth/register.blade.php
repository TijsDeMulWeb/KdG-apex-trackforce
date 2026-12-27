<x-auth-layout title="Create account">
    <form method="post" action="{{ route('register.store') }}">
        @csrf
        <x-auth-field name="name" label="Driver name" maxlength="14" autocomplete="nickname" autofocus />
        <x-auth-field name="email" label="Email" type="email" autocomplete="email" />
        <x-auth-field name="password" label="Password (8 characters or more)" type="password" autocomplete="new-password" />
        <x-auth-field name="password_confirmation" label="Repeat password" type="password" autocomplete="new-password" />
        <button>Create account</button>
    </form>
    <p>Already racing with an account? <a href="{{ route('login.create') }}">Sign in</a></p>
</x-auth-layout>
