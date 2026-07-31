/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * Vite build and test configuration.
 * - Builds a single-page app for deployment at /rag-doc-toolkit/
 * - Runs tests in Node.js environment (no DOM required for unit tests)
 */
export default defineConfig({
  plugins: [react()],
  base: '/rag-doc-toolkit/',
  test: {
    environment: 'node',
    include: ['tests/unit/**/*.test.ts'],
  },
});
