#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { localWebVideo, normalizeRemoteWebVideoUrl, serveWebVideo } from '../../dist/webvideo/server.js';

const usage = 'Usage: webvideo-play [directory | webvideo.json | https://host/video/webvideo.json] [--host address] [--port number]';

async function main() {
  const { values, positionals } = parseArgs({
    options: {
      host: { type: 'string', default: '127.0.0.1' },
      port: { type: 'string', default: '0' },
      help: { type: 'boolean', short: 'h' },
    },
    allowPositionals: true,
  });
  if (values.help) return console.log(usage);
  if (positionals.length > 1) throw new Error(usage);
  const host = values.host.trim();
  if (!host) throw new Error('--host requires an address');
  const port = Number(values.port);
  if (!/^\d+$/.test(values.port) || port > 65535) throw new Error('--port must be between 0 and 65535');

  const [target = '.'] = positionals;
  const remote = /^https?:\/\//i.test(target);
  const source = remote ? normalizeRemoteWebVideoUrl(target) : localWebVideo(target);
  if (!source) throw new Error(`No webvideo.json found at ${target}`);
  const query = remote ? new URL(target).search : '';
  await serveWebVideo({ kind: remote ? 'remote' : 'local', ...source }, port, host,
    url => console.log(`Open ${url}${query} to play. Press Ctrl+C to stop.`),
    () => ({
      player: readFileSync(new URL('./player.js', import.meta.url), 'utf8'),
      embed: readFileSync(new URL('./embed.js', import.meta.url), 'utf8'),
    }));
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
