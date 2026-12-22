// Runs the whole resolver matrix again on the admitted Vite 7 patch; the demo fixture covers Vite 8.
// Node's test runner gives each file its own process, so this setting does not leak.
process.env.MODULELENS_MATRIX_VITE = 'node_modules/vite-7';
await import('./resolver-matrix.test.mjs');
