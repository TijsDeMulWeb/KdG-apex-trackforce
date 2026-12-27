import { registerHooks } from 'node:module'

registerHooks({
  load: (url, context, next) =>
    url.endsWith('.css') ? { format: 'module', source: '', shortCircuit: true } : next(url, context),
})

/** Just enough of a page for the race screen to run in Node. */
class Element {
  innerHTML = ''
  outerHTML = ''
  textContent = ''
  className = ''
  id = ''
  style = {}
  classList = { toggle() {}, add() {}, remove() {} }
  setAttribute() {}
  appendChild() {}
  replaceChildren() {}
  animate() {}
  remove() {}
  insertAdjacentHTML(_: string, html: string) {
    this.innerHTML += html
  }
  querySelectorAll() {
    return [...this.innerHTML.matchAll(/ id="([^"]+)"/g)].map(([, id]) =>
      Object.assign(new Element(), { id })
    )
  }
}
const page = new Element()
Object.assign(globalThis, {
  window: { addEventListener() {}, dispatchEvent() {} },
  document: {
    querySelector: (selector: string) =>
      selector === '#ui' ? page : selector === '#session' ? null : new Element(),
    createElement: () => new Element(),
    createElementNS: () => new Element(),
  },
})
export const screenText = () => page.innerHTML
