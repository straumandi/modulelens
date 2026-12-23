import React from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Inspector } from '../../../packages/ui/Inspector';
import { initTheme } from '../../../packages/ui/theme';
import '../../../packages/ui/styles.css';
import './site.css';
import { Landing } from './Landing';

initTheme();
const client = new QueryClient({ defaultOptions: { queries: { refetchOnWindowFocus: false } } });
createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <QueryClientProvider client={client}>
      <Landing>
        <Inspector embedded />
      </Landing>
    </QueryClientProvider>
  </React.StrictMode>,
);
