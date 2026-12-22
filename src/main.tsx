import { StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Routes, Route } from 'react-router-dom'
import './App.css'
import App from './App.tsx'
import { NotFound } from './components/NotFound.tsx'
import { RouteErrorBoundary } from './components/RouteErrorBoundary.tsx'
import { PageLoader } from './components/SlimeLoader.tsx'

const root = document.getElementById('root')!
root.dataset.ready = 'true' // the app's script arrived (see boot.js)
createRoot(root).render(
  <StrictMode>
    <BrowserRouter>
      <RouteErrorBoundary>
        <Suspense fallback={<PageLoader />}>
          <Routes>
            <Route path="/" element={<App />} />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </Suspense>
      </RouteErrorBoundary>
    </BrowserRouter>
  </StrictMode>,
)
