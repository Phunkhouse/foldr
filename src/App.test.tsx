import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { App } from './App'
import { keepBrowserMenuInTextFields } from './contextMenu'

afterEach(cleanup)

it('lets the user move the window by the title bar and app name', () => {
  render(<App />)
  expect(screen.getByRole('banner').hasAttribute('data-tauri-drag-region')).toBe(true)
  expect(screen.getByText('Foldr').hasAttribute('data-tauri-drag-region')).toBe(true)
})

it('shows the browser menu only in text fields', () => {
  keepBrowserMenuInTextFields()
  render(
    <>
      <App />
      <input aria-label="Path" />
    </>,
  )
  // fireEvent returns false when the menu is blocked.
  expect(fireEvent.contextMenu(screen.getByText('Foldr'))).toBe(false)
  expect(fireEvent.contextMenu(screen.getByRole('textbox'))).toBe(true)
})
