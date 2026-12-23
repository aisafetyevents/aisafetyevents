// Keeps one GitHub issue up to date, found by its title and a hidden mark in its text.
const api = async (path, options = {}) => {
  const res = await fetch(`https://api.github.com/repos/${process.env.GITHUB_REPOSITORY}${path}`, {
    ...options,
    headers: { authorization: `Bearer ${process.env.GITHUB_TOKEN}`, accept: 'application/vnd.github+json', 'content-type': 'application/json' },
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(`GitHub answered HTTP ${res.status} for ${path}`);
  return res.json();
};

export const mark = (name) => `<!-- aisafetyevents:${name} -->`;

// The issue our own workflow opened. Anyone can open an issue with the same text, so the author counts too.
export async function findIssue(name, request = api) {
  const list = await request('/issues?state=open&creator=github-actions%5Bbot%5D&per_page=100');
  return list.find((i) => !i.pull_request && String(i.body || '').includes(mark(name))) || null;
}

export async function saveIssue(issue, { name, title, body }, request = api) {
  const text = `${mark(name)}\n${body}`.slice(0, 65000);
  if (issue) return request(`/issues/${issue.number}`, { method: 'PATCH', body: JSON.stringify({ title, body: text }) });
  return request('/issues', { method: 'POST', body: JSON.stringify({ title, body: text }) });
}

export const comment = (issue, body, request = api) => request(`/issues/${issue.number}/comments`, { method: 'POST', body: JSON.stringify({ body: body.slice(0, 65000) }) });
export const closeIssue = (issue, request = api) => request(`/issues/${issue.number}`, { method: 'PATCH', body: JSON.stringify({ state: 'closed', state_reason: 'completed' }) });
