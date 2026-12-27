import test from 'node:test'
import { assertDraft } from './support/circuits'

for (const seed of [1, 2, 3, 4, 5, 6])
  test(`Random draft ${seed} keeps a sound circuit and three choices for 20 pieces`, () =>
    assertDraft('random', seed))
