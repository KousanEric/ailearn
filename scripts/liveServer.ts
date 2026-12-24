// Lets the development server hand out the progress of training that is running right now.
import type { Plugin } from 'vite';
import { eventOf, liveStatus, packCheckpoint, rawFile, readConfig } from './packRun.ts';

export function liveServer(): Plugin {
  return {
    name: 'live-training',
    configureServer(server) {
      server.middlewares.use('/live-data', (req, res) => {
        const parts = (req.url ?? '').split('?')[0]?.split('/').filter(Boolean) ?? [];
        const reply = (status: number, body: object | string): void => {
          res.statusCode = status;
          res.setHeader('content-type', 'application/json');
          res.setHeader('cache-control', 'no-store');
          res.end(typeof body === 'string' ? body : JSON.stringify(body));
        };
        try {
          const [kind, name = '', generation = ''] = parts;
          if (kind === 'index') return reply(200, [eventOf()]);
          if (kind === 'status') return reply(200, liveStatus());
          if (kind === 'model') return reply(200, rawFile('model.json'));
          if (kind === 'view' && /^[\w-]+$/.test(name)) return reply(200, rawFile(`${name}/view.json`));
          if (kind === 'brain' && /^[\w-]+$/.test(name) && /^\d+$/.test(generation)) {
            return reply(200, { config: readConfig(name), checkpoint: packCheckpoint(name, Number(generation)) });
          }
          reply(404, { error: 'not found' });
        } catch (e) {
          reply(500, { error: String(e) });
        }
      });
    },
  };
}
