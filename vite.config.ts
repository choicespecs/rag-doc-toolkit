/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  base: '/rag-doc-toolkit/',
  test: {
    environment: 'node',
    include: ['tests/unit/**/*.test.ts'],
  },
});
