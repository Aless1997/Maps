import { fileURLToPath } from 'node:url';

export default {
  plugins: [{
    name: 'api',
    // In sviluppo l'API gira nello stesso processo di Vite.
    async configureServer(server) {
      const { createApi } = await import('./server/api.js');
      const api = createApi({ file: process.env.DB_FILE || fileURLToPath(new URL('./data/quests.db', import.meta.url)) });
      server.middlewares.use((req, res, next) => (req.url.startsWith('/api/') ? api.handle(req, res) : next()));
      server.httpServer?.once('close', () => api.close());
    },
  }],
  server: { watch: { ignored: ['**/data/**'] } },
};
