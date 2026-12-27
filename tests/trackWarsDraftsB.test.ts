import test from 'node:test'
import { assertDraft } from './support/circuits'

for (const seed of [7, 8, 9, 10, 11, 12])
  test(`Random draft ${seed} keeps a sound circuit and three choices for 20 pieces`, () =>
    assertDraft('random', seed))
