import { lazy, StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import './index.css'
import { ToastProvider } from '@/store/ToastContext'

const ErpApp = lazy(() => import('@/erp/ErpApp'))

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <ToastProvider>
        <Suspense fallback={null}>
          <ErpApp />
        </Suspense>
      </ToastProvider>
    </BrowserRouter>
  </StrictMode>,
)
