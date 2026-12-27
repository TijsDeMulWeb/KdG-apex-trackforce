import { escapeText } from './save'
import { $, ib, toast } from './ui'

export const shareLink = (url: string, token: string) =>
  `<div class="flex share"><input readonly id="link-${token}" aria-label="Share link" value="${escapeText(url)}">${ib('copylink-' + token, 'Copy link', 'Copy')}</div>`

/** The clipboard API only exists on https and localhost, so fall back to the selected text. */
export async function copyLink(token: string) {
  const field = $<HTMLInputElement>('#link-' + token)
  field.select()
  try {
    if (navigator.clipboard) await navigator.clipboard.writeText(field.value)
    else if (!document.execCommand('copy')) throw Error('Copy refused')
    toast('Link copied')
  } catch {
    toast('Press Ctrl+C or Cmd+C to copy the selected link')
  }
}
