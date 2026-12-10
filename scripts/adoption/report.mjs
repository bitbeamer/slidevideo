#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { gunzipSync } from 'node:zlib';

const { values } = parseArgs({
  options: {
    days: { type: 'string' },
    'logs-dir': { type: 'string' },
    's3-bucket': { type: 'string' },
    stack: { type: 'string' },
    region: { type: 'string' },
    'no-npm': { type: 'boolean' },
    json: { type: 'boolean' },
    help: { type: 'boolean', short: 'h' },
  },
});

if (values.help) {
  console.log(`Usage: node scripts/adoption/report.mjs [options]

Summarize SlideVideo adoption from npm download counts and CloudFront access logs.

Options:
  --days <n>          Window in days ending today UTC (default: 14)
  --logs-dir <dir>    Read downloaded CloudFront .gz/.log files from a local folder
  --s3-bucket <name>  Sync s3://<name>/cloudfront/ into a temporary folder and parse
  --stack <name>      Resolve SiteLogsBucketName from CloudFormation stack (e.g. slidevideo-website)
  --region <region>   AWS region for --stack lookup (default: us-east-1)
  --no-npm            Skip querying api.npmjs.org
  --json              Emit structured JSON summary on stdout
`);
  process.exit(0);
}

const days = Math.max(1, Number.parseInt(values.days ?? '14', 10));
if (!Number.isFinite(days)) throw new Error('--days must be a positive integer.');

const endDate = new Date();
endDate.setUTCHours(0, 0, 0, 0);
const startDate = new Date(endDate.getTime() - (days - 1) * 86_400_000);
const isoDay = date => date.toISOString().slice(0, 10);
const startIso = isoDay(startDate);
const endIso = isoDay(endDate);

async function fetchNpmDownloads() {
  if (values['no-npm']) return null;
  const url = `https://api.npmjs.org/downloads/range/${startIso}:${endIso}/@slidevideo%2fcli`;
  const response = await fetch(url, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(10_000) });
  if (response.status === 404) return { available: false, total: 0, daily: [] };
  if (!response.ok) throw new Error(`npm downloads API returned HTTP ${response.status}`);
  const payload = await response.json();
  const daily = (payload.downloads ?? []).map(entry => ({ day: entry.day, downloads: entry.downloads }));
  const total = daily.reduce((sum, entry) => sum + entry.downloads, 0);
  return { available: true, start: payload.start ?? startIso, end: payload.end ?? endIso, total, daily };
}

async function walkFiles(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...await walkFiles(full));
    else if (entry.isFile() && (entry.name.endsWith('.gz') || entry.name.endsWith('.log'))) files.push(full);
  }
  return files.sort();
}

function decodeCloudFrontUa(raw) {
  try {
    return decodeURIComponent(raw.replaceAll('%2520', '%20'));
  } catch {
    return raw;
  }
}

async function parseCloudFrontLogs(dir) {
  const files = await walkFiles(dir);
  const cliByDay = new Map();
  const cliByPlatform = new Map();
  const cliByVersion = new Map();
  const agentFunnel = {
    '/llms.txt': 0,
    '/llms-full.txt': 0,
    '/install.md': 0,
    '/examples/slidevideo.yaml': 0,
    '/examples/slides.md': 0,
  };
  const webFunnel = {
    '/': 0,
    '/examples.html': 0,
    '/guide.html': 0,
    '/changelog.html': 0,
    '/contact': 0,
    '/media/slidevideo-overview.mp4': 0,
    '/media/uno-rules.mp4': 0,
  };
  let parsedRows = 0;

  for (const file of files) {
    const raw = await readFile(file);
    const text = (file.endsWith('.gz') ? gunzipSync(raw) : raw).toString('utf8');
    let fields = null;
    for (const line of text.split(/\r?\n/)) {
      if (!line) continue;
      if (line.startsWith('#Fields:')) {
        fields = line.slice('#Fields:'.length).trim().split(/\s+/);
        continue;
      }
      if (line.startsWith('#')) continue;
      const cols = line.split('\t');
      const idx = name => fields ? fields.indexOf(name) : -1;
      const date = cols[idx('date') >= 0 ? idx('date') : 0];
      const method = cols[idx('cs-method') >= 0 ? idx('cs-method') : 5];
      const uri = cols[idx('cs-uri-stem') >= 0 ? idx('cs-uri-stem') : 7];
      const status = Number(cols[idx('sc-status') >= 0 ? idx('sc-status') : 8]);
      const uaRaw = cols[idx('cs(User-Agent)') >= 0 ? idx('cs(User-Agent)') : 10] ?? '';
      if (!date || date < startIso || date > endIso) continue;
      parsedRows++;
      if (method !== 'GET' || !(status === 200 || status === 206 || status === 304)) continue;

      const ua = decodeCloudFrontUa(uaRaw);
      if (uri === '/release.json') {
        const match = /^slidevideo-cli\/([^\s(]+)(?:\s+\(([^;)]+);\s*([^)]+)\))?/i.exec(ua);
        if (match) {
          const [, version, platform = 'unknown', arch = 'unknown'] = match;
          cliByDay.set(date, (cliByDay.get(date) ?? 0) + 1);
          const platKey = `${platform}/${arch}`;
          cliByPlatform.set(platKey, (cliByPlatform.get(platKey) ?? 0) + 1);
          cliByVersion.set(version, (cliByVersion.get(version) ?? 0) + 1);
        }
      }
      if (Object.hasOwn(agentFunnel, uri)) agentFunnel[uri]++;
      const normalizedWebUri = uri === '/index.html' ? '/' : uri;
      if (Object.hasOwn(webFunnel, normalizedWebUri)) {
        // Count initial MP4 playback/downloads (200, or 206 only if not over-counting every byte-range chunk? Note: CloudFront logs each range request; report as requests)
        webFunnel[normalizedWebUri]++;
      }
    }
  }

  const mapToObject = map => Object.fromEntries([...map.entries()].sort((a, b) => a[0].localeCompare(b[0])));
  const totalCliChecks = [...cliByDay.values()].reduce((sum, n) => sum + n, 0);
  return {
    files_scanned: files.length,
    rows_in_window: parsedRows,
    cli_daily_checks: {
      total: totalCliChecks,
      by_day: mapToObject(cliByDay),
      by_platform: mapToObject(cliByPlatform),
      by_version: mapToObject(cliByVersion),
    },
    agent_funnel: agentFunnel,
    web_requests: webFunnel,
  };
}

let tempLogsDir;
try {
  const npmStats = await fetchNpmDownloads();
  let logsDir = values['logs-dir'] ? path.resolve(values['logs-dir']) : undefined;
  let bucket = values['s3-bucket'];
  if (!bucket && values.stack) {
    const region = values.region ?? 'us-east-1';
    bucket = execFileSync('aws', [
      'cloudformation', 'describe-stacks',
      '--region', region,
      '--stack-name', values.stack,
      '--query', "Stacks[0].Outputs[?OutputKey=='SiteLogsBucketName'].OutputValue | [0]",
      '--output', 'text',
    ], { encoding: 'utf8' }).trim();
    if (!bucket || bucket === 'None') throw new Error(`Stack ${values.stack} has no SiteLogsBucketName output.`);
  }
  if (bucket) {
    tempLogsDir = await mkdtemp(path.join(tmpdir(), 'slidevideo-cf-logs-'));
    execFileSync('aws', ['s3', 'sync', `s3://${bucket}/cloudfront/`, tempLogsDir, '--only-show-errors'], { stdio: 'inherit' });
    logsDir = tempLogsDir;
  }

  const cloudfront = logsDir ? await parseCloudFrontLogs(logsDir) : null;
  const report = { window: { start: startIso, end: endIso, days }, npm: npmStats, cloudfront };

  if (values.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(`SlideVideo adoption summary (${startIso} .. ${endIso}, ${days}d)`);
    if (npmStats) {
      console.log(`\nnpm (@slidevideo/cli): ${npmStats.available ? `${npmStats.total} downloads` : 'package not yet indexed'}`);
    }
    if (cloudfront) {
      console.log(`\nCloudFront logs (${cloudfront.files_scanned} files, ${cloudfront.rows_in_window} requests in window):`);
      console.log(`  CLI 24h update checks (/release.json): ${cloudfront.cli_daily_checks.total}`);
      for (const [day, count] of Object.entries(cloudfront.cli_daily_checks.by_day)) {
        console.log(`    ${day}: ${count}`);
      }
      if (Object.keys(cloudfront.cli_daily_checks.by_platform).length) {
        console.log(`  CLI platforms: ${Object.entries(cloudfront.cli_daily_checks.by_platform).map(([k, v]) => `${k}=${v}`).join(', ')}`);
      }
      if (Object.keys(cloudfront.cli_daily_checks.by_version).length) {
        console.log(`  CLI versions:  ${Object.entries(cloudfront.cli_daily_checks.by_version).map(([k, v]) => `${k}=${v}`).join(', ')}`);
      }
      console.log('  Agent install & starter funnel:');
      for (const [uri, count] of Object.entries(cloudfront.agent_funnel)) {
        console.log(`    ${uri}: ${count}`);
      }
      console.log('  Website & media requests (GET 200/206/304):');
      for (const [uri, count] of Object.entries(cloudfront.web_requests)) {
        console.log(`    ${uri}: ${count}`);
      }
    }
  }
} finally {
  if (tempLogsDir) await rm(tempLogsDir, { recursive: true, force: true });
}
