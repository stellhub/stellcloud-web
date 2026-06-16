import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    port: 5180,
    strictPort: true,
    proxy: {
      '/api/stellcloud/control-plane': {
        target: 'http://localhost:18080',
        changeOrigin: true,
      },
      '/api/stellorbit': {
        target: 'http://localhost:18080',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api\/stellorbit/, ''),
      },
      '/api/stellnula': {
        target: 'http://localhost:18180',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api\/stellnula/, ''),
      },
      '/api/stellspec': {
        target: 'http://localhost:18280',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api\/stellspec/, ''),
      },
      '/api/stellflow': {
        target: 'http://localhost:18380',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api\/stellflow/, ''),
      },
      '/api/stellgate': {
        target: 'http://localhost:18480',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api\/stellgate/, ''),
      },
    },
  },
});
