import type { NativePreview } from '../preview/contracts.js';

export function nativePreview(command: (command: string, positionMs?: number) => Promise<unknown>): NativePreview {
  return {
    async request(req, res) {
      const url = new URL(req.url ?? '/', 'http://localhost');
      const control = url.searchParams.get('command');
      const action = req.method === 'GET' && url.pathname === '/native/frame' ? 'frame'
        : req.method === 'POST' && url.pathname === '/native/control' && ['play', 'pause', 'restart', 'seek'].includes(control ?? '') ? control : undefined;
      if (!action) { res.writeHead(404); res.end(); return; }
      let positionMs: number | undefined;
      if (action === 'seek') {
        const raw = url.searchParams.get('position_ms');
        const parsed = raw !== null ? Number(raw) : Number.NaN;
        if (!Number.isFinite(parsed) || parsed < 0) {
          res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Invalid seek position');
          return;
        }
        positionMs = parsed;
      }
      const state = await command(action, positionMs);
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(state));
    },
  };
}
