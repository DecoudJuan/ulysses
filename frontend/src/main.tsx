import { StrictMode, Suspense, lazy } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'

const App = lazy(() => import('./App.tsx'))
const Landing = lazy(() => import('./Landing.tsx').then((m) => ({ default: m.Landing })))
const LegalPage = lazy(() => import('./LegalPage.tsx').then((m) => ({ default: m.LegalPage })))

// The public build (`--mode landing`) serves the landing and the legal pages;
// the demo build serves the wallet app on every path.
const path = location.pathname.replace(/\/+$/, '') || '/'
const LEGAL = ['/privacidad', '/terminos', '/cookies']

const view =
  import.meta.env.MODE === 'landing' ? (
    LEGAL.includes(path) ? <LegalPage slug={path.slice(1)} /> : <Landing />
  ) : (
    <App />
  )

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Suspense fallback={null}>{view}</Suspense>
  </StrictMode>,
)
