import test from 'node:test'
import { assertDraft } from './support/circuits'

// Always taking the longest piece, only ramps, only bends or only outward pieces.
for (const habit of ['longest', 'ramps', 'bends', 'sideways'])
  test(`A match of 20 pieces survives the ${habit} habit`, () => assertDraft(habit, 101))
