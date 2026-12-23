// Runs the whole resolver matrix again on the versions `npm create vite` installs today:
// the native TypeScript 7 compiler and Vite 8.4.
process.env.MODULELENS_MATRIX_VITE = 'node_modules/vite-8-4';
process.env.MODULELENS_MATRIX_TYPESCRIPT = 'node_modules/typescript-7';
process.env.MODULELENS_MATRIX_VERSIONS = '7.1.2 8.4.5';
await import('./resolver-matrix.test.mjs');
