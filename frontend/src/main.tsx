import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { Landing } from './Landing.tsx'

// The landing lives at /, the wallet app at /app (and anything under it).
const isApp = location.pathname.startsWith('/app')

createRoot(document.getElementById('root')!).render(
  <StrictMode>{isApp ? <App /> : <Landing />}</StrictMode>,
)
