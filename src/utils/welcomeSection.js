// Native anchor URLs remain copyable, but in-app clicks should focus and
// reveal their local heading without changing route state or the role.
export function focusWelcomeSection(id) {
  const section = document.getElementById(id)
  if (!section) return
  section.scrollIntoView({ block: 'start' })
  section.querySelector('h2, h3')?.focus({ preventScroll: true })
}
