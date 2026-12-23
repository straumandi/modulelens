// Runs the whole resolver matrix again on the admitted Vite 7 patch, paired with TypeScript 6.
// Node's test runner gives each file its own process, so these settings do not leak.
process.env.MODULELENS_MATRIX_VITE = 'node_modules/vite-7';
process.env.MODULELENS_MATRIX_TYPESCRIPT = 'node_modules/typescript-6';
process.env.MODULELENS_MATRIX_VERSIONS = '6.0.3 7.3.8';
await import('./resolver-matrix.test.mjs');
