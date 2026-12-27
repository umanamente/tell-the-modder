// Issues of the private repository that collects the reports.

// A free Worker may send 50 requests in one run.
const maxPages = 15;

export async function openIssue(settings, title, body) {
  const issue = await post(settings, 'issues', { title, body, labels: ['player-report'] });
  return issue.number;
}

export async function openComment(settings, issue, body) {
  await post(settings, `issues/${issue}/comments`, { body });
}

export const listIssues = (settings, since) => list(settings, `issues?labels=player-report&state=all&since=${since}T00:00:00Z`);
export const listComments = (settings, since) => list(settings, `issues/comments?since=${since}T00:00:00Z`);

async function list(settings, path) {
  const result = [];
  for (let page = 1; page <= maxPages; page++) {
    const part = await call(settings, `${path}&sort=updated&direction=desc&per_page=100&page=${page}`);
    result.push(...part);
    if (part.length < 100) break;
  }
  return result;
}

const post = (settings, path, data) => call(settings, path, { method: 'POST', body: JSON.stringify(data) });

/** What GitHub says about the repository and the token. Throws if GitHub does not answer. */
export async function inspect(settings) {
  const response = await request(settings, '');
  if (response.status >= 500 || response.status === 429) throw new Error(`GitHub answered ${response.status}`);
  const repository = response.ok ? await response.json() : null;
  return { status: response.status, repository, expires: response.headers.get('github-authentication-token-expiration') };
}

async function call(settings, path, options = {}) {
  const response = await request(settings, `/${path}`, options);
  if (!response.ok) throw Object.assign(new Error(`GitHub answered ${response.status}`), { status: response.status });
  return response.json();
}

function request(settings, path, options = {}) {
  return fetch(`https://api.github.com/repos/${settings.repository}${path}`, {
    ...options,
    headers: {
      authorization: `Bearer ${settings.githubToken}`,
      accept: 'application/vnd.github+json',
      'content-type': 'application/json',
      'user-agent': 'tell-the-modder-server',
    },
  });
}
