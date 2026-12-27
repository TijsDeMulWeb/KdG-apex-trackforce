@props(['name', 'label', 'type' => 'text'])

<label for="{{ $name }}">{{ $label }}</label>
<input
    id="{{ $name }}"
    name="{{ $name }}"
    type="{{ $type }}"
    value="{{ $type === 'password' ? '' : old($name) }}"
    required
    @error($name) aria-invalid="true" aria-describedby="{{ $name }}-error" @enderror
    {{ $attributes }}
>
@error($name)
    <p class="error" id="{{ $name }}-error">{{ $message }}</p>
@enderror
