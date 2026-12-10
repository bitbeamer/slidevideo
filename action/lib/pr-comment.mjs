import { COMMENT_MARKER } from './diff.mjs';

export async function upsertPrComment({
  repo,
  prNumber,
  token,
  body,
  apiUrl = 'https://api.github.com',
  fetchImpl = globalThis.fetch,
}) {
  if (!repo || !prNumber || !token) {
    return { action: 'skipped', reason: 'missing_pr_context' };
  }

  const base = apiUrl.replace(/\/+$/, '');
  const headers = {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token}`,
    'User-Agent': 'slidevideo-github-action',
    'X-GitHub-Api-Version': '2022-11-28',
  };

  const listUrl = `${base}/repos/${repo}/issues/${prNumber}/comments?per_page=100`;
  const listRes = await fetchImpl(listUrl, { method: 'GET', headers });
  if (!listRes.ok) {
    throw new Error(`Failed to list PR comments (${listRes.status})`);
  }

  const comments = await listRes.json();
  const existing = Array.isArray(comments)
    ? comments.find((comment) => typeof comment?.body === 'string' && comment.body.includes(COMMENT_MARKER))
    : undefined;

  if (existing && existing.id) {
    const updateUrl = `${base}/repos/${repo}/issues/comments/${existing.id}`;
    const updateRes = await fetchImpl(updateUrl, {
      method: 'PATCH',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ body }),
    });
    if (!updateRes.ok) {
      throw new Error(`Failed to update PR comment ${existing.id} (${updateRes.status})`);
    }
    const updated = await updateRes.json();
    return { action: 'updated', id: updated.id, url: updated.html_url };
  }

  const createUrl = `${base}/repos/${repo}/issues/${prNumber}/comments`;
  const createRes = await fetchImpl(createUrl, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ body }),
  });
  if (!createRes.ok) {
    throw new Error(`Failed to create PR comment (${createRes.status})`);
  }
  const created = await createRes.json();
  return { action: 'created', id: created.id, url: created.html_url };
}
