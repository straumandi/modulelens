import React from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Inspector } from '../../../packages/ui/Inspector';
import '../../../packages/ui/styles.css';
const client = new QueryClient({ defaultOptions: { queries: { refetchOnWindowFocus: false } } });
createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <QueryClientProvider client={client}>
      <Inspector />
    </QueryClientProvider>
  </React.StrictMode>,
);
