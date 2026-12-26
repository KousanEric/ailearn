// Lets the development server hand out the progress of training that is running right now.
import { existsSync } from 'node:fs';
import type { Plugin } from 'vite';
import { EVENT_IDS } from '../src/sim/events.ts';
import { ROOTS, duelStatus, eventOf, hasBegun, hasMatches, packCheckpoint, rawFile, readConfig, roomsStatus } from './packRun.ts';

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
          // /index, and for every event /<event>/status, /<event>/model, /<event>/view/<ai> and /<event>/brain/<ai>/<generation>.
          // Duels and log rolling: /<event>/matches, /<event>/fighter/<ai>/<generation>, /<event>/league/index and /<event>/league/<ai>
          const begun = ROOTS.filter(hasBegun);
          if (parts[0] === 'index') return reply(200, begun.map(eventOf));
          const known = (EVENT_IDS as readonly string[]).includes(parts[0] ?? '');
          const [kind, name = '', generation = ''] = known ? parts.slice(1) : parts;
          // The newest basics and the matches of an event may lie in different sets of runs.
          const about = known ? begun.filter((r) => eventOf(r) === parts[0]) : ROOTS.slice(0, 1);
          const root = (['matches', 'fighter', 'league'].includes(kind ?? '') && about.find(hasMatches)) || about[0];
          if (!root) return reply(404, { error: 'nobody has practised this yet' });
          if (kind === 'status') return reply(200, roomsStatus(root));
          if (kind === 'model') return reply(200, rawFile('model.json', root));
          if (kind === 'view' && /^[\w-]+$/.test(name)) return reply(200, rawFile(`${name}/view.json`, root));
          if (kind === 'league' && /^[\w-]+$/.test(name)) return existsSync(`${root}/league/index.json`) ? reply(200, rawFile(`league/${name}.json`, root)) : reply(404, { error: 'no league yet' });
          if (kind === 'matches') return reply(200, duelStatus(root));
          if (kind === 'fighter' && /^[\w-]+$/.test(name) && /^\d+$/.test(generation)) return reply(200, rawFile(`${name}/gen-${generation}.json`, root));
          if (kind === 'brain' && /^[\w-]+$/.test(name) && /^\d+$/.test(generation)) {
            return reply(200, { config: readConfig(name, root), checkpoint: packCheckpoint(name, Number(generation), root) });
          }
          reply(404, { error: 'not found' });
        } catch (e) {
          reply(500, { error: String(e) });
        }
      });
    },
  };
}
