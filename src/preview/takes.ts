import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { parseDocument } from 'yaml';
import { requireCondition } from '../errors.js';
import { digest } from '../media.js';
import { validateStoryboard } from '../storyboard.js';

export async function acceptTake(source: string, revision: string, id: string, pcm: Buffer) {
  requireCondition(pcm.length > 0 && pcm.length % 2 === 0, 'TAKE', 'Empty or incomplete take. Record again.');
  const original = await readFile(source, 'utf8');
  const stale = 'Storyboard changed. Reload before recording again.';
  requireCondition(digest(original) === revision, 'TAKE', stale);
  const doc = parseDocument(original);
  const index = doc.toJS().narration.findIndex((item: { id: string }) => item.id === id);
  requireCondition(index >= 0, 'TAKE', stale);
  const file = './recordings/' + randomUUID() + '.wav';
  const audio = join(dirname(source), file);
  doc.deleteIn(['narration', index, 'voice']);
  doc.setIn(['narration', index, 'audio'], file);
  validateStoryboard(doc.toJS(), source);
  const header = Buffer.alloc(44);
  header.write('RIFF'); header.writeUInt32LE(pcm.length + 36, 4); header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16); header.writeUInt16LE(1, 20); header.writeUInt16LE(1, 22);
  header.writeUInt32LE(24000, 24); header.writeUInt32LE(48000, 28);
  header.writeUInt16LE(2, 32); header.writeUInt16LE(16, 34);
  header.write('data', 36); header.writeUInt32LE(pcm.length, 40);
  const temporary = source + '.' + randomUUID() + '.tmp';
  await mkdir(dirname(audio), { recursive: true });
  try {
    await writeFile(audio, Buffer.concat([header, pcm]), { flag: 'wx', mode: 0o600 });
    await writeFile(temporary, doc.toString({ lineWidth: 0 }), { flag: 'wx', mode: (await stat(source)).mode & 0o777 });
    requireCondition(await readFile(source, 'utf8') === original, 'TAKE', stale);
    await rename(temporary, source);
  } catch (error) {
    await rm(audio, { force: true });
    throw error;
  } finally {
    await rm(temporary, { force: true });
  }
}
