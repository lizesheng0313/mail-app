export function installDialogViewport() {
  const viewport = window.visualViewport
  if (!viewport) return () => {}
  const update = () => {
    document.documentElement.style.setProperty('--app-dialog-height', `${viewport.height}px`)
    document.documentElement.style.setProperty('--app-dialog-top', `${viewport.offsetTop}px`)
  }
  update()
  viewport.addEventListener('resize', update)
  viewport.addEventListener('scroll', update)
  return () => {
    viewport.removeEventListener('resize', update)
    viewport.removeEventListener('scroll', update)
    document.documentElement.style.removeProperty('--app-dialog-height')
    document.documentElement.style.removeProperty('--app-dialog-top')
  }
}
