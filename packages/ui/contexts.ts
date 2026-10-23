import type { Context } from '../contracts';

// Shared presentation labels; resolver selection and analysis stay in the inspector/engine.
export const contextNames: Record<Context, string> = {
  typescript: 'TypeScript',
  vite: 'Vite · client',
  node: 'Node · ESM',
};
export const contextSymbols: Record<Context, string> = {
  typescript: 'TS',
  vite: 'V',
  node: 'N',
};
