import type { ContextKey } from '../contracts';

// Shared presentation labels; resolver selection and analysis stay in the inspector/engine.
export const contextNames: Record<ContextKey, string> = {
  typescript: 'TypeScript',
  vite: 'Vite · client',
  node: 'Node · ESM',
};
export const contextSymbols: Record<ContextKey, string> = {
  typescript: 'TS',
  vite: 'V',
  node: 'N',
};
