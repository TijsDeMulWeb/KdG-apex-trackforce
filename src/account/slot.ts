import { decodeProfile, type Profile } from '../save'
import type { Meta } from './reconcile'

export type Slot = Meta & { profile: Profile }
type Store = Pick<Storage, 'getItem' | 'setItem'>

export const slotKey = (driver: number) => `apex-trackforge-v1:account:${driver}`

export function readSlot(storage: Store, driver: number): Slot | null {
  try {
    const { profile, revision, pending, sent } = JSON.parse(storage.getItem(slotKey(driver))!)
    return { profile: decodeProfile(JSON.stringify(profile)), revision, pending, sent }
  } catch {
    return null
  }
}

export function writeSlot(storage: Store, driver: number, slot: Slot) {
  storage.setItem(slotKey(driver), JSON.stringify(slot))
}
