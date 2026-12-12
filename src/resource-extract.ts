import type { AuthoredSceneResources, SceneLink, SceneResources, SceneSnippet } from './contracts.js';

const TERMINAL_LANGUAGES = new Set([
  'sh', 'bash', 'zsh', 'shell', 'shellsession', 'console', 'terminal', 'powershell', 'ps1', 'pwsh', 'cmd', 'bat', 'fish',
]);

function decodeEntities(text: string): string {
  return text.replace(/&(amp|lt|gt|quot|apos|#39|#(\d+)|#x([0-9a-fA-F]+));/g, (match, name, dec, hex) => {
    if (name === 'amp') return '&';
    if (name === 'lt') return '<';
    if (name === 'gt') return '>';
    if (name === 'quot') return '"';
    if (name === 'apos' || name === '#39') return "'";
    if (dec || hex) {
      const n = dec ? Number(dec) : parseInt(hex, 16);
      return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '';
    }
    return match;
  });
}

function stripTags(html: string): string {
  return decodeEntities(html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
}

function stripCodeTags(html: string): string {
  return decodeEntities(html.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ''));
}

export function isSafeLinkUrl(raw: string): boolean {
  const value = raw.trim();
  if (!value || value.startsWith('#') || value.startsWith('//')) return false;
  if (/^(?:\/(?!\/)|\.\/|\.\.\/)/.test(value)) return true;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' || parsed.protocol === 'mailto:';
  } catch {
    return false;
  }
}

export function classifySnippetKind(language?: string, code = ''): 'terminal' | 'code' {
  const normalized = language?.trim().toLowerCase() ?? '';
  if (normalized && TERMINAL_LANGUAGES.has(normalized)) return 'terminal';
  if (!normalized) {
    const nonEmpty = code.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    if (nonEmpty.length > 0 && nonEmpty.every(line => /^(?:\$|PS>|#)\s+/.test(line))) {
      return 'terminal';
    }
  }
  return 'code';
}

export function stripShellPrompts(code: string): string {
  const lines = code.split(/\r?\n/);
  const commandLines = lines.filter(line => {
    const trimmed = line.trim();
    return trimmed.length > 0 && !trimmed.startsWith('#');
  });
  if (!commandLines.length) return code;
  const hasPrompt = commandLines.every(line => /^(?:\$\s+|PS>\s*)/.test(line.trimStart()));
  if (!hasPrompt) return code;
  return lines
    .map(line => line.replace(/^\s*(?:\$\s+|PS>\s*)/, ''))
    .join('\n');
}

function normalizeSnippet(input: { language?: string; kind?: 'terminal' | 'code'; label?: string; code: string }): SceneSnippet | undefined {
  const code = input.code.replace(/\r\n?/g, '\n').replace(/^\n+|\n+$/g, '');
  if (!code.trim()) return undefined;
  const language = input.language?.trim().toLowerCase() || undefined;
  const kind = input.kind ?? classifySnippetKind(language, code);
  const copyText = kind === 'terminal' ? stripShellPrompts(code) : code;
  const label = input.label?.trim() || undefined;
  return {
    ...(language ? { language } : {}),
    kind,
    ...(label ? { label } : {}),
    code,
    ...(copyText !== code ? { copy_text: copyText } : {}),
  };
}

function addUniqueLink(target: SceneLink[], seen: Set<string>, label: string, url: string) {
  const trimmedUrl = url.trim();
  if (!isSafeLinkUrl(trimmedUrl)) return;
  if (seen.has(trimmedUrl)) return;
  seen.add(trimmedUrl);
  const cleanLabel = label.trim() || trimmedUrl;
  target.push({ label: cleanLabel, url: trimmedUrl });
}

function addUniqueSnippet(target: SceneSnippet[], seen: Set<string>, snippet: SceneSnippet | undefined) {
  if (!snippet) return;
  const key = `${snippet.kind}\0${snippet.language ?? ''}\0${snippet.code}`;
  if (seen.has(key)) return;
  seen.add(key);
  target.push(snippet);
}

function extractHtmlAnchorsAndPre(html: string, links: SceneLink[], seenLinks: Set<string>, snippets: SceneSnippet[], seenSnippets: Set<string>) {
  const prePattern = /<pre\b[^>]*>\s*<code\b([^>]*)>([\s\S]*?)<\/code>\s*<\/pre>/gi;
  let preMatch: RegExpExecArray | null;
  while ((preMatch = prePattern.exec(html)) !== null) {
    const attrs = preMatch[1] ?? '';
    const langMatch = attrs.match(/\bclass\s*=\s*["'][^"']*\blang(?:uage)?-([a-zA-Z0-9_+-]+)/i)
      ?? attrs.match(/\bdata-lang(?:uage)?\s*=\s*["']([a-zA-Z0-9_+-]+)["']/i);
    const code = stripCodeTags(preMatch[2] ?? '');
    addUniqueSnippet(snippets, seenSnippets, normalizeSnippet({ language: langMatch?.[1], code }));
  }

  const strippedPre = html.replace(prePattern, '');
  const anchorPattern = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
  let aMatch: RegExpExecArray | null;
  while ((aMatch = anchorPattern.exec(strippedPre)) !== null) {
    const attrs = aMatch[1] ?? '';
    const hrefMatch = attrs.match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
    const href = decodeEntities(hrefMatch?.[1] ?? hrefMatch?.[2] ?? hrefMatch?.[3] ?? '');
    const label = stripTags(aMatch[2] ?? '');
    addUniqueLink(links, seenLinks, label, href);
  }
}

export function extractMarkdownResources(markdown: string): SceneResources {
  const links: SceneLink[] = [];
  const snippets: SceneSnippet[] = [];
  const seenLinks = new Set<string>();
  const seenSnippets = new Set<string>();

  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  const outsideCode: string[] = [];
  let fenceChar = '';
  let fenceLen = 0;
  let fenceLang = '';
  let fenceLines: string[] = [];

  for (const line of lines) {
    const fenceMatch = line.match(/^\s{0,3}(`{3,}|~{3,})(.*)$/);
    if (fenceMatch) {
      const marker = fenceMatch[1];
      const info = (fenceMatch[2] ?? '').trim();
      if (!fenceChar) {
        fenceChar = marker[0];
        fenceLen = marker.length;
        const langToken = info.split(/[\s{]+/)[0] ?? '';
        fenceLang = /^[a-zA-Z0-9_+-]+$/.test(langToken) ? langToken : '';
        fenceLines = [];
        continue;
      }
      if (marker[0] === fenceChar && marker.length >= fenceLen && info.length === 0) {
        addUniqueSnippet(snippets, seenSnippets, normalizeSnippet({
          language: fenceLang || undefined,
          code: fenceLines.join('\n'),
        }));
        fenceChar = '';
        fenceLen = 0;
        fenceLang = '';
        fenceLines = [];
        continue;
      }
    }
    if (fenceChar) {
      fenceLines.push(line);
    } else {
      outsideCode.push(line);
    }
  }

  const prose = outsideCode.join('\n');
  extractHtmlAnchorsAndPre(prose, links, seenLinks, snippets, seenSnippets);

  const withoutInlineCode = prose.replace(/`[^`\n]+`/g, '');
  const mdLinkPattern = /(!?)\[([^\]\n]+)\]\(([^)\s]+)(?:\s+["'][^"']*["'])?\)/g;
  let mdMatch: RegExpExecArray | null;
  while ((mdMatch = mdLinkPattern.exec(withoutInlineCode)) !== null) {
    if (mdMatch[1] === '!') continue;
    const label = stripTags(mdMatch[2] ?? '');
    const url = decodeEntities(mdMatch[3] ?? '');
    addUniqueLink(links, seenLinks, label, url);
  }

  return {
    ...(links.length ? { links } : {}),
    ...(snippets.length ? { snippets } : {}),
  };
}

export function extractHtmlResources(html: string): SceneResources {
  const links: SceneLink[] = [];
  const snippets: SceneSnippet[] = [];
  const seenLinks = new Set<string>();
  const seenSnippets = new Set<string>();
  extractHtmlAnchorsAndPre(html, links, seenLinks, snippets, seenSnippets);
  return {
    ...(links.length ? { links } : {}),
    ...(snippets.length ? { snippets } : {}),
  };
}

export function mergeSceneResources(
  autoSources: readonly (SceneResources | undefined)[],
  authored?: AuthoredSceneResources,
): { links: SceneLink[]; snippets: SceneSnippet[] } {
  const links: SceneLink[] = [];
  const snippets: SceneSnippet[] = [];
  const seenLinks = new Set<string>();
  const seenSnippets = new Set<string>();

  for (const source of autoSources) {
    if (!source) continue;
    for (const link of source.links ?? []) addUniqueLink(links, seenLinks, link.label, link.url);
    for (const snippet of source.snippets ?? []) addUniqueSnippet(snippets, seenSnippets, snippet);
  }

  if (authored) {
    for (const link of authored.links ?? []) addUniqueLink(links, seenLinks, link.label, link.url);
    for (const snippet of authored.snippets ?? []) addUniqueSnippet(snippets, seenSnippets, normalizeSnippet(snippet));
  }

  return { links, snippets };
}
