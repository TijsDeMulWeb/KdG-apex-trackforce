<?php

use App\Circuits\Course;
use App\Circuits\TrackInspector;
use Illuminate\Support\Arr;

// The same file runs through the game's own checks in tests/circuits.test.ts.
function circuitFixtures(): array
{
    return json_decode(file_get_contents(__DIR__.'/../fixtures/circuits.json'), true);
}

function patchedTrack(array $case): array
{
    $track = circuitFixtures()['bases'][$case['base']];

    foreach ($case['set'] ?? [] as $path => $value) {
        data_set($track, $path, $value);
    }

    Arr::forget($track, $case['unset'] ?? []);

    return $track;
}

it('has the same limits as the game', function () {
    expect(TrackInspector::$limits)->toEqual(circuitFixtures()['limits']);
});

it('gives every shared circuit case the answer the game gives', function (array $case) {
    expect((new TrackInspector)->problem(patchedTrack($case)))->toBe($case['error']);
})->with(fn () => collect(circuitFixtures()['cases'])->mapWithKeys(fn (array $case) => [$case['name'] => [$case]])->all());

it('builds the same road as the game', function (array $expected) {
    $course = new Course(circuitFixtures()['bases'][$expected['base']]);

    $match = function (array $sample, array $wanted) {
        foreach (['x', 'y', 'z', 'width'] as $key) {
            expect($sample[$key])->toEqualWithDelta($wanted[$key], 1e-6);
        }

        expect($sample['index'])->toBe($wanted['index']);

        $wanted['loop'] === null
            ? expect($sample['loop'])->toBeNull()
            : expect($sample['loop'])->toEqualWithDelta($wanted['loop'], 1e-6);
    };

    expect($course->length)->toEqualWithDelta($expected['length'], 1e-6)
        ->and(count($course->samples))->toBe($expected['count']);

    foreach ($expected['samples'] as $wanted) {
        $match($course->samples[$wanted['at']], $wanted);
    }

    foreach ($expected['nearest'] as $wanted) {
        $match($course->nearest(...$wanted['from']), $wanted);
    }
})->with(fn () => collect(circuitFixtures()['geometry'])->mapWithKeys(fn (array $expected) => [$expected['base'] => [$expected]])->all());
