import { StrictMode, Suspense, lazy } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import { parseApprovalRoute } from './components/approvalRoute.ts'
import { ErrorBoundary } from './components/ErrorBoundary.tsx'
import { LangProvider } from './lib/lang.ts'

const App = lazy(() => import('./App.tsx'))
const Landing = lazy(() => import('./Landing.tsx').then((m) => ({ default: m.Landing })))
const LegalPage = lazy(() => import('./LegalPage.tsx').then((m) => ({ default: m.LegalPage })))
const ApprovalPage = lazy(() => import('./components/ApprovalPage.tsx').then((m) => ({ default: m.ApprovalPage })))
const CreatePage = lazy(() => import('./create/CreatePage.tsx').then((m) => ({ default: m.CreatePage })))

// The public build (`--mode landing`) serves the landing and the legal pages;
// the demo build serves the wallet app on every path, except a pending-
// approval link (#34), which opens its own page instead of App — decided
// once here so App's own hooks (Lace, the agent key, the chat…) never run
// on a page whose only job is to decode and co-sign one transaction.
// Dev only: ?shot fixes the hero height so a tall headless screenshot shows every section.
if (import.meta.env.DEV && location.search.includes('shot')) document.documentElement.dataset.shot = '1'

// Old approval links (#34) built with the public site's address: send them to the demo.
if (import.meta.env.MODE === 'landing' && (location.pathname.startsWith('/approve') || /^#\/?approve\//.test(location.hash)))
  location.replace('https://demo-ulysses-wallet.pages.dev' + location.pathname + location.search + location.hash)

const path = location.pathname.replace(/\/+$/, '') || '/'
const LEGAL = ['/privacidad', '/terminos', '/cookies', '/technical']
const approvalRoute = import.meta.env.MODE === 'landing' ? null : parseApprovalRoute(window.location.hash)

const view =
  import.meta.env.MODE === 'landing' ? (
    LEGAL.includes(path) ? <LegalPage slug={path.slice(1)} /> : <Landing />
  ) : approvalRoute ? (
    <ApprovalPage route={approvalRoute} />
  ) : path === '/crear' ? (
    <CreatePage />
  ) : (
    <App />
  )

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <LangProvider>
        <Suspense fallback={null}>{view}</Suspense>
      </LangProvider>
    </ErrorBoundary>
  </StrictMode>,
)
