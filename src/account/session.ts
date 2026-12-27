// Only the Laravel page renders #session. The standalone file has no accounts.
const node = typeof document === 'undefined' ? null : document.querySelector<HTMLElement>('#session')

export const session = node && {
  name: node.dataset.name,
  loginUrl: node.dataset.loginUrl,
  registerUrl: node.dataset.registerUrl,
}

export const signIn = () => location.assign(session!.loginUrl!)

export const register = () => location.assign(session!.registerUrl!)

export const logout = () => document.querySelector<HTMLFormElement>('#logout')!.requestSubmit()
