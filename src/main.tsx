import { lazy, StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import './index.css'
import App from './App.tsx'
import { DataProvider } from '@/store/DataContext'
import { AuthProvider } from '@/store/AuthContext'
import { ToastProvider } from '@/store/ToastContext'
import { supabase } from '@/lib/supabase'

// With Supabase switched on in .env.local the server version runs; otherwise the browser demo.
const ErpApp = lazy(() => import('@/erp/ErpApp'))

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      {supabase ? (
        <ToastProvider>
          <Suspense fallback={null}>
            <ErpApp />
          </Suspense>
        </ToastProvider>
      ) : (
        <DataProvider>
          <AuthProvider>
            <ToastProvider>
              <App />
            </ToastProvider>
          </AuthProvider>
        </DataProvider>
      )}
    </BrowserRouter>
  </StrictMode>,
)
