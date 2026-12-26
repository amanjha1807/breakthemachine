import { config } from '../../config.js';
import { mapLimit } from '../../util/mapLimit.js';
import { LIMITS, skipReason, priority, languageOf } from './files.js';

// Imports a public GitHub repository (or one folder of it) for auditing.
// Only api.github.com and raw.githubusercontent.com are contacted, at fixed
// URLs built from a validated owner/repo, so the URL cannot be pointed elsewhere.
export class GithubError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

const NAME = /^[A-Za-z0-9_.-]{1,100}$/;
export function parseRepoUrl(input) {
  let url;
  try {
    url = new URL(String(input).trim().replace(/^(?!https?:\/\/)/, 'https://'));
  } catch {
    throw new GithubError('Enter a GitHub link like https://github.com/owner/repo');
  }
  if (!/^(www\.)?github\.com$/i.test(url.hostname)) throw new GithubError('Only github.com repositories are supported.');
  const [owner, rawRepo, kind, ...rest] = url.pathname.split('/').filter(Boolean);
  const repo = rawRepo?.replace(/\.git$/, '');
  if (!NAME.test(owner ?? '') || !NAME.test(repo ?? '')) throw new GithubError('Enter a GitHub link like https://github.com/owner/repo');
  // /tree/<branch>/<folder>: the branch name may itself contain slashes, so it is resolved later.
  return { owner, repo, treePath: kind === 'tree' || kind === 'blob' ? rest.map(decodeURIComponent) : [] };
}

async function gh(path, { raw = false } = {}) {
  const headers = { 'User-Agent': 'BreakTheMachine', Accept: raw ? 'application/vnd.github.raw' : 'application/vnd.github+json' };
  if (config.GITHUB_TOKEN) headers.Authorization = `Bearer ${config.GITHUB_TOKEN}`;
  let res;
  for (let attempt = 0; !res; attempt++) {
    try {
      res = await fetch(`https://api.github.com${path}`, { headers, redirect: 'error', signal: AbortSignal.timeout(20000) });
    } catch {
      if (attempt >= 2) throw new GithubError('Could not reach GitHub. Check the internet connection and try again.', 502);
    }
  }
  if (res.status === 404) throw new GithubError('Repository, branch or folder not found. Private repositories need GITHUB_TOKEN on the server.', 404);
  if (res.status === 403 || res.status === 429) throw new GithubError('GitHub rate limit reached. Try again later, or set GITHUB_TOKEN on the server.', 429);
  if (res.status === 422) throw new GithubError('Branch or commit not found.', 422);
  if (!res.ok) throw new GithubError(`GitHub returned status ${res.status}.`, 502);
  return raw ? res.text() : res.json();
}

const enc = p => p.split('/').map(encodeURIComponent).join('/');

export async function importGithub(input, { branch } = {}) {
  const { owner, repo, treePath } = parseRepoUrl(input);
  const meta = await gh(`/repos/${owner}/${repo}`);

  // Work out which part of /tree/... is the branch and which is the folder.
  let ref = branch?.trim() || null;
  let folder = '';
  if (!ref && treePath.length) {
    for (let i = treePath.length; i >= 1 && !ref; i--) {
      const candidate = treePath.slice(0, i).join('/');
      try {
        await gh(`/repos/${owner}/${repo}/commits/${enc(candidate)}`);
        ref = candidate;
        folder = treePath.slice(i).join('/');
      } catch (err) {
        if (err.status !== 404 && err.status !== 422) throw err;
      }
    }
  }
  ref ||= meta.default_branch;
  const commit = await gh(`/repos/${owner}/${repo}/commits/${enc(ref)}`);
  const sha = commit.sha;
  const tree = await gh(`/repos/${owner}/${repo}/git/trees/${sha}?recursive=1`);

  const skipped = {};
  const candidates = [];
  for (const e of tree.tree ?? []) {
    if (e.type !== 'blob') continue;
    if (folder && !e.path.startsWith(`${folder}/`)) continue;
    const why = skipReason(e.path, e.size);
    if (why) {
      if (languageOf(e.path) || /\.(js|ts|py)$/i.test(e.path)) skipped[why] = (skipped[why] ?? 0) + 1;
      continue;
    }
    candidates.push(e);
  }
  candidates.sort((a, b) => priority(a.path) - priority(b.path) || a.path.length - b.path.length);

  const picked = [];
  let total = 0;
  for (const e of candidates) {
    if (picked.length >= LIMITS.files || total + e.size > LIMITS.totalChars) {
      skipped['over the project size limit'] = (skipped['over the project size limit'] ?? 0) + 1;
      continue;
    }
    picked.push(e);
    total += e.size;
  }

  // Raw downloads are retried once: GitHub's CDN occasionally drops a request.
  const download = async path => {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await fetch(`https://raw.githubusercontent.com/${owner}/${repo}/${sha}/${enc(path)}`, {
          headers: { 'User-Agent': 'BreakTheMachine' }, redirect: 'error', signal: AbortSignal.timeout(20000),
        });
        if (res.ok) return (await res.text()).slice(0, LIMITS.fileChars);
        if (res.status === 404) return null;
      } catch { /* retry */ }
    }
    return null;
  };
  const files = await mapLimit(picked, 6, async e => {
    const content = await download(e.path);
    return content === null ? null : { path: e.path, language: languageOf(e.path), content };
  });

  return {
    source: { kind: 'github', repo: `${owner}/${repo}`, url: `https://github.com/${owner}/${repo}`, ref, commit: sha, folder: folder || null, private: Boolean(meta.private) },
    files: files.filter(Boolean),
    failed: files.filter(f => !f).length,
    skipped,
    truncated: Boolean(tree.truncated),
  };
}
