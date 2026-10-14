import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  base: './',
  server: { host: '127.0.0.1', port: 5173, strictPort: true },
  preview: { host: '127.0.0.1', port: 4173, strictPort: true },
  build: { target: 'es2022', sourcemap: false,
    rolldownOptions: { output: { codeSplitting: { includeDependenciesRecursively: false, groups: [
      { name: 'react-runtime', test: /node_modules[\\/]react(?:-dom)?[\\/]/ },
      { name: 'game-domain', test: /[\\/]src[\\/]domain[\\/]/ },
      { name: 'game-catalog', test: /[\\/]src[\\/]content[\\/]/ },
      { name: 'decimal-runtime', test: /node_modules[\\/]decimal\.js[\\/]/ },
      { name: 'objectives-content', test: /[\\/]objectives[\\/].*\.json$/ },
      { name: 'design-content', test: /[\\/]design[\\/].*\.json$/ },
      { name: 'rules-content', test: /[\\/]rules[\\/].*\.json$/ },
      { name: 'research-content', test: /[\\/]research[\\/].*\.json$/ },
    ] } } },
  },
  test: { include: ['src/**/*.test.ts', 'tests/**/*.test.ts'], environment: 'node', testTimeout: 60000 },
});
