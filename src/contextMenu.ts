/** The browser's menu includes Reload, which doesn't belong in Foldr. Keep the menu only in text fields. */
export function keepBrowserMenuInTextFields() {
  document.addEventListener('contextmenu', (e) => {
    if (!(e.target as Element).closest('input')) e.preventDefault()
  })
}
