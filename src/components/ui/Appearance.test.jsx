import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'
import AuthLayout from '../../layouts/AuthLayout.jsx'
import ThemeToggle from './ThemeToggle.jsx'
import { initializeTheme } from './theme.js'

afterEach(() => {
  localStorage.removeItem('smartsales.theme')
  delete document.documentElement.dataset.theme
})

it('defaults to light and restores the selected theme on the next visit', async () => {
  const user = userEvent.setup()
  initializeTheme()
  expect(document.documentElement.dataset.theme).toBe('light')
  const view = render(<ThemeToggle />)
  await user.tab()
  await user.keyboard(' ')
  expect(screen.getByRole('button', { name: 'Dark mode', pressed: true })).toHaveFocus()
  view.unmount()
  delete document.documentElement.dataset.theme
  initializeTheme()
  expect(document.documentElement.dataset.theme).toBe('dark')
  render(<ThemeToggle />)
  await user.click(screen.getByRole('button', { name: 'Dark mode' }))
  expect(localStorage.getItem('smartsales.theme')).toBe('light')
})

it('keeps the theme switch usable when browser storage is unavailable', async () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('Blocked') })
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('Blocked') })
  initializeTheme()
  render(<ThemeToggle />)
  await userEvent.click(screen.getByRole('button', { name: 'Dark mode' }))
  expect(document.documentElement.dataset.theme).toBe('dark')
})

it('keeps named destinations available when navigation is collapsed', async () => {
  const user = userEvent.setup()
  render(<MemoryRouter initialEntries={['/admin']}><AuthLayout /></MemoryRouter>)
  const toggle = screen.getByRole('button', { name: 'Collapse navigation' })
  await user.click(toggle)
  expect(toggle).toHaveAttribute('aria-expanded', 'false')
  const sales = screen.getByRole('link', { name: 'Sales' })
  await user.click(sales)
  expect(sales).toHaveAttribute('aria-current', 'page')
  await user.click(screen.getByRole('button', { name: 'Expand navigation' }))
  expect(toggle).toHaveAttribute('aria-expanded', 'true')
})
