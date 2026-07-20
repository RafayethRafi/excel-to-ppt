import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import AppLayout from './components/layout/AppLayout.jsx';
import ProjectsPage from './features/projects/ProjectsPage.jsx';
import ProjectDetailPage from './features/projects/ProjectDetailPage.jsx';
import FileDetailPage from './features/files/FileDetailPage.jsx';
import DeckViewerPage from './features/files/DeckViewerPage.jsx';

const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 30_000, retry: 1 } },
});

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <Routes>
          <Route element={<AppLayout />}>
            <Route index element={<ProjectsPage />} />
            <Route path="/projects/:slug" element={<ProjectDetailPage />} />
            <Route path="/projects/:slug/files/:fileKey" element={<FileDetailPage />} />
            <Route
              path="/projects/:slug/files/:fileKey/versions/:version"
              element={<DeckViewerPage />}
            />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </QueryClientProvider>
  );
}
