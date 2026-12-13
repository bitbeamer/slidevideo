import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const [root, directory, options] = process.argv.slice(2);
const api = await import(pathToFileURL(join(root, 'dist/api/API.js')).href);
// A missing package must fail locally. Downloads belong to explicit installation.
api.setGlobalOption('packageBaseURL', 'offline:');
api.setGlobalOption('logLevel', 'silent');
const pcm = await readFile(join(directory, 'audio.raw'));
const audioChannels = [new Float32Array(pcm.buffer, pcm.byteOffset, pcm.byteLength / 4)];
const transcript = await readFile(join(directory, 'script.txt'), 'utf8');
const { wordTimeline } = await api.align({ audioChannels, sampleRate: 16000 }, transcript, JSON.parse(options));
await writeFile(join(directory, 'words.json'), JSON.stringify(wordTimeline, ['text', 'startOffsetUtf16', 'endOffsetUtf16', 'startTime', 'endTime']));
