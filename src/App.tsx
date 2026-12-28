import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { AuthProvider } from '@/contexts/AuthContext'
import ProtectedRoute from '@/components/ProtectedRoute'
import AppLayout from '@/layouts/AppLayout'
import AuthPage from '@/pages/AuthPage'
import CampusGistPage from '@/pages/CampusGistPage'
import ScoopPage from '@/pages/ScoopPage'
import TrendzPage from '@/pages/TrendzPage'
import NewsPage from '@/pages/NewsPage'
import AdminPage from '@/pages/AdminPage'
import ChatPage from '@/pages/ChatPage'

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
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
      </AuthProvider>
    </BrowserRouter>
  )
}
