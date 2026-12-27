// Only the Laravel page renders #session. The standalone file has no accounts.
const node = typeof document === 'undefined' ? null : document.querySelector<HTMLElement>('#session')

export const session = node && {
  id: Number(node.dataset.id) || undefined,
  name: node.dataset.name,
  loadUrl: node.dataset.loadUrl,
  saveUrl: node.dataset.saveUrl,
  circuitsUrl: node.dataset.circuitsUrl,
  circuitUrl: node.dataset.circuitUrl,
  publishUrl: node.dataset.publishUrl,
  publicationUrl: node.dataset.publicationUrl,
  csrf: node.dataset.csrf,
  communityUrl: node.dataset.communityUrl,
  emailLoginUrl: node.dataset.emailLoginUrl,
  loginUrl: node.dataset.loginUrl,
  registerUrl: node.dataset.registerUrl,
}

export const signIn = () => location.assign(session!.loginUrl!)

export const emailSignIn = () => location.assign(session!.emailLoginUrl!)

export const register = () => location.assign(session!.registerUrl!)

export const logout = () => document.querySelector<HTMLFormElement>('#logout')!.requestSubmit()
