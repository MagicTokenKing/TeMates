import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

// Inject a strict Content-Security-Policy only into production builds. The dev
// server needs Vite's inline React Refresh preamble and websocket connection.
function productionCsp(): Plugin {
  return {
    name: 'temates-production-csp',
    apply: 'build',
    transformIndexHtml(html) {
      const policy = [
        "default-src 'self'",
        "script-src 'self'",
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: blob:",
        "media-src 'self' blob:",
        "connect-src 'self'",
        "object-src 'none'",
        "base-uri 'none'",
        "form-action 'none'"
      ].join('; ');
      return html.replace('<head>', `<head>\n    <meta http-equiv="Content-Security-Policy" content="${policy}" />`);
    }
  };
}

export default defineConfig({
  base: './',
  plugins: [react(), productionCsp()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'chrome130'
  }
});
