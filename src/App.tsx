import { lazy, Suspense } from 'react'
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { Loader2 } from 'lucide-react'
import { AuthProvider } from '@/contexts/AuthContext'
import ProtectedRoute from '@/components/ProtectedRoute'
import AppLayout from '@/layouts/AppLayout'
import AuthPage from '@/pages/AuthPage'
import CampusGistPage from '@/pages/CampusGistPage'
import ScoopPage from '@/pages/ScoopPage'

// Secondary routes load on demand, keeping the initial bundle small.
const TrendzPage = lazy(() => import('@/pages/TrendzPage'))
const NewsPage = lazy(() => import('@/pages/NewsPage'))
const ChatPage = lazy(() => import('@/pages/ChatPage'))
const AdminPage = lazy(() => import('@/pages/AdminPage'))

function RouteFallback() {
  return (
    <div className="flex items-center justify-center py-20 text-brand-400 gap-2 text-sm">
      <Loader2 className="w-5 h-5 animate-spin" /> Loading…
    </div>
  )
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Suspense fallback={<RouteFallback />}>
          <Routes>
            <Route path="/auth" element={<AuthPage />} />

            <Route
              path="/"
              element={
                <ProtectedRoute>
                  <AppLayout />
                </ProtectedRoute>
              }
            >
              <Route index element={<Navigate to="/campus-gist" replace />} />
              <Route path="campus-gist" element={<CampusGistPage />} />
              <Route path="scoop" element={<ScoopPage />} />
              <Route path="trendz" element={<TrendzPage />} />
              <Route path="news" element={<NewsPage />} />
              <Route path="chat" element={<ChatPage />} />
              <Route
                path="admin"
                element={
                  <ProtectedRoute adminOnly>
                    <AdminPage />
                  </ProtectedRoute>
                }
              />
            </Route>

            {/* Catch-all */}
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
      </AuthProvider>
    </BrowserRouter>
  )
}
