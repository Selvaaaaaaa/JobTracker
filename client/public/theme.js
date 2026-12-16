const osTheme = matchMedia('(prefers-color-scheme: dark)')
let choice = 'system'
try {
  choice = localStorage.getItem('theme') || 'system'
} catch {
  /* storage disabled */
}
function applyTheme(mode) {
  choice = ['dark', 'light'].includes(mode) ? mode : 'system'
  document.documentElement.dataset.mode = choice
  document.documentElement.dataset.theme =
    choice === 'system' ? (osTheme.matches ? 'dark' : 'light') : choice
}
applyTheme(choice)
osTheme.addEventListener('change', () => applyTheme(choice))
window.addEventListener('storage', (event) => {
  if (event.key === 'theme') applyTheme(event.newValue)
})
window.addEventListener('theme-change', (event) => {
  applyTheme(event.detail)
  try {
    localStorage.setItem('theme', choice)
  } catch {
    /* ephemeral preference */
  }
})
