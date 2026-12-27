import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    minify: 'terser',
    terserOptions: {
      compress: {
        // Remove só console.log; console.error/warn ficam para diagnosticar
        // falhas em produção.
        pure_funcs: ['console.log'],
        drop_debugger: true,
      },
    },

    assetsInlineLimit: 4096,

    sourcemap: false,       
    chunkSizeWarningLimit: 1000, 
  }
});