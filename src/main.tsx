import '@fontsource/barlow/400.css'
import '@fontsource/barlow/500.css'
import '@fontsource/barlow/600.css'
import '@fontsource/barlow-condensed/400.css'
import '@fontsource/barlow-condensed/600.css'
import '@fontsource/barlow-condensed/700.css'
import './index.css'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { App, SetupNeeded } from './App'
import { LiveUpdates } from './components/LiveUpdates'
import { AuthProvider } from './context/AuthContext'
import { ChatProvider } from './context/ChatContext'
import { PostModalProvider } from './context/PostModalContext'
import { ToastProvider } from './context/ToastContext'
import { isConfigured } from './lib/supabase'

const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 30_000, retry: 1 } },
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {isConfigured ? (
      <QueryClientProvider client={queryClient}>
        <BrowserRouter>
          <ToastProvider>
            <AuthProvider>
              <PostModalProvider>
                <ChatProvider>
                  <LiveUpdates />
                  <App />
                </ChatProvider>
              </PostModalProvider>
            </AuthProvider>
          </ToastProvider>
        </BrowserRouter>
      </QueryClientProvider>
    ) : (
      <SetupNeeded />
    )}
  </StrictMode>,
)
