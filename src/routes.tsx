import type { ComponentType } from 'react'
import { createBrowserRouter, Navigate } from 'react-router'

import { RootLayout } from './layouts/RootLayout'
import LandingPage from './pages/LandingPage'
import NotFoundPage from './pages/NotFoundPage'
import SignupPage from './pages/SignupPage'

const RELOAD_KEY = 'hackaiol.reloadedForChunk'
const RELOAD_WINDOW_MS = 10_000

/**
 * Lazy loads a page. A tab opened before a deploy still asks for the old
 * chunk names, which no longer exist, so a failed import reloads the page
 * once to pick up the new ones. A second failure within a few seconds is
 * a real outage and shows the error instead of reloading in a loop.
 */
function lazyPage(load: () => Promise<{ default: ComponentType }>) {
  return async () => {
    try {
      return { Component: (await load()).default }
    } catch (err) {
      let last = 0
      try {
        last = Number(sessionStorage.getItem(RELOAD_KEY) ?? 0)
        if (Date.now() - last > RELOAD_WINDOW_MS) {
          sessionStorage.setItem(RELOAD_KEY, String(Date.now()))
          window.location.reload()
          // Keep the router waiting so the error never flashes.
          return new Promise<never>(() => {})
        }
      } catch {
        // Storage blocked: no way to tell a loop apart, so don't reload.
      }
      throw err
    }
  }
}

export const router = createBrowserRouter([
  {
    element: <RootLayout />,
    children: [
      { path: '/', element: <LandingPage /> },
      { path: '/signup', element: <SignupPage /> },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
  // The backoffice is lazy loaded, so its code stays out of the public
  // bundle. AdminLayout guards every screen under /admin.
  {
    path: '/admin/login',
    lazy: lazyPage(() => import('./pages/admin/AdminLoginPage')),
  },
  {
    path: '/admin',
    lazy: lazyPage(() => import('./pages/admin/AdminLayout')),
    children: [
      { index: true, element: <Navigate to="participants" replace /> },
      {
        path: 'participants',
        lazy: lazyPage(() => import('./pages/admin/AdminParticipantsPage')),
      },
      {
        path: 'teams',
        lazy: lazyPage(() => import('./pages/admin/AdminTeamsPage')),
      },
      {
        path: 'checkin',
        lazy: lazyPage(() => import('./pages/admin/AdminCheckinPage')),
      },
      { path: '*', element: <Navigate to="participants" replace /> },
    ],
  },
])
