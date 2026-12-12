import { mkdir, readFile, readdir, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import type { RunManifest, Stage, Schedule } from './contracts.js';
import { hashFile, json, saveJson } from './media.js';
import { requireCondition, ProductionError } from './errors.js';
import { packagePath } from './installation.js';
function formatRunTimestamp(now: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
}
export async function createDefaultRunDirectory(baseDir = resolve('runs'), now = new Date()): Promise<string> {
  await mkdir(baseDir, { recursive: true });
  const stamp = formatRunTimestamp(now);
  for (let suffix = 1; suffix <= 1000; suffix++) {
    const candidate = join(baseDir, suffix === 1 ? stamp : `${stamp}-${suffix}`);
    try {
      await mkdir(candidate);
      return candidate;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    }
  }
  throw new ProductionError('NEW_RUN_REQUIRED', `Could not allocate a unique run directory under ${baseDir}`);
}
export class Run {
  constructor(public directory: string, public manifest: RunManifest) {}
  static async open(directory: string, storyboard: string, inputs: Record<string, string>, input_hash: string) {
    await mkdir(directory, { recursive: true });
    let manifest: RunManifest;
    try { manifest = await json<RunManifest>(join(directory, 'manifest.json')); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw new ProductionError('RUN_MANIFEST', `Cannot read run manifest in ${directory}`);
      const entries = await readdir(directory);
      requireCondition(entries.every(entry => entry === '.lock'), 'NEW_RUN_REQUIRED', 'Run has no manifest and is not empty. Start with a new or empty run directory.');
      const { version } = await json<{ version: string }>(packagePath('package.json'));
      manifest = { version: 1, run_id: randomUUID(), created_at: new Date().toISOString(), storyboard, inputs, input_hash, versions: { node: process.version, slidevideo: version }, stages: {} };
      await saveJson(join(directory, 'inputs/storyboard.json'), { source: storyboard, content: await readFile(storyboard, 'utf8'), inputs });
      await saveJson(join(directory, 'manifest.json'), manifest);
    }
    requireCondition(manifest.version === 1 && manifest.input_hash === input_hash && manifest.storyboard === storyboard, 'RUN_MISMATCH', 'Run inputs changed. Start a new run directory.');
    return new Run(directory, manifest);
  }
  async verify(stage: Stage) {
    const result = this.manifest.stages[stage];
    requireCondition(result?.status === 'completed', 'STAGE_REQUIRED', `Complete ${stage} first`);
    for (const [file, expected] of Object.entries(result.artifacts)) {
      let actual: string;
      try { actual = await hashFile(file); } catch { throw new ProductionError('ARTIFACT_MISSING', `Required ${stage} artifact is unavailable: ${file}`); }
      requireCondition(actual === expected, 'ARTIFACT_CHANGED', `Required ${stage} artifact changed: ${file}`);
    }
  }
  async exportSchedule(destination: string, schedule: Schedule) {
    const protectedFiles = new Set([
      ...await filesIn(this.directory), ...Object.keys(this.manifest.inputs),
      ...Object.values(this.manifest.stages).flatMap(stage => stage ? Object.keys(stage.artifacts) : []),
      ...Object.keys(this.manifest.captions ?? {}),
      ...this.manifest.output ? [this.manifest.output] : [],
    ]);
    const protectedIdentities = new Set<string>();
    for (const file of protectedFiles) {
      try {
        const info = await stat(file, { bigint: true });
        protectedIdentities.add(`${info.dev}:${info.ino}`);
      } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
    }
    for (const path of [resolve(destination), `${resolve(destination)}.tmp`]) {
      requireCondition(!protectedFiles.has(path), 'EXPORT_TARGET', `Export would replace a run file or input: ${path}`);
      try {
        const info = await stat(path, { bigint: true });
        requireCondition(!protectedIdentities.has(`${info.dev}:${info.ino}`), 'EXPORT_TARGET', `Export aliases a run file or input: ${path}`);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      }
    }
    await saveJson(resolve(destination), schedule);
  }
  async stage(name: Stage, files: string[], operation: () => Promise<void>, prehashed: Record<string, string> = {}): Promise<void> {
    if (this.manifest.stages[name]?.status === 'completed') { await this.verify(name); return; }
    this.manifest.stages[name] = { status: 'running', artifacts: {} }; await this.save();
    try {
      await operation();
      const known = new Map(Object.entries(prehashed).map(([file, sha256]) => [resolve(file), sha256]));
      const artifacts: Record<string, string> = {};
      for (const file of new Set(files.map(file => resolve(file)))) artifacts[file] = known.get(file) ?? await hashFile(file);
      this.manifest.stages[name] = { status: 'completed', artifacts };
      const pending = this.manifest.pending_assembly;
      if (name === 'assemble') delete this.manifest.pending_assembly;
      try { await this.save(); }
      catch (error) {
        if (pending) this.manifest.pending_assembly = pending;
        throw error;
      }
      return;
    } catch (error) {
      const failure = error instanceof ProductionError ? error : new ProductionError('INTERNAL', String(error), 1);
      failure.context.stage = name;
      this.manifest.stages[name] = { status: 'failed', artifacts: {}, error: { code: failure.code, message: failure.message } }; await this.save(); throw failure;
    }
  }
  async save() { await saveJson(join(this.directory, 'manifest.json'), this.manifest); }
}
export async function filesIn(directory: string): Promise<string[]> {
  const files: string[] = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await filesIn(path)); else files.push(path);
  }
  return files;
}
