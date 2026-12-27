// Reports as issues of a private GitHub repository.
// Another tracker needs the same members, see Docs/Protocol.md. Only this file knows GitHub.

// A free Worker may send 50 requests in one run.
const maxPages = 15;

export const isRepository = text => /^[\w-]+\/[\w.-]+$/.test(text ?? '');

// wrangler.toml holds this example until the author writes the own repository.
export const isChosen = text => Boolean(text) && text !== 'owner/repository';

export class GitHubTracker {
  constructor({ repository, githubToken }) { Object.assign(this, { repository, githubToken }); }

  /** A new place gets the welcome text once. */
  get place() { return this.repository; }

  /** The page where the author reads the issue. */
  link(issue) { return `https://github.com/${this.repository}/issues/${issue}`; }

  welcome = `Reports of players arrive here as issues. Keep this repository private: reports hold data of players.

- Players see only comments that start with \`/reply\`, for example \`/reply Fixed in the next version\`.
- The labels \`accepted\` and \`question\`, and closing the issue, change the state that players see.

You can close this issue.`;

  renew = 'Regenerate the token on GitHub and replace the secret `GITHUB_TOKEN` of the server.';

  /** The first thing that keeps reports from arriving, in words for the author, and the last day of the access. Throws if GitHub does not answer. */
  async check() {
    if (!isRepository(this.repository)) return { problem: 'The variable REPOSITORY must look like owner/repository.' };
    if (!this.githubToken) return { problem: 'The secret GITHUB_TOKEN is missing.' };
    const response = await this.#request('');
    if (response.status >= 500 || response.status === 429) throw new Error(`GitHub answered ${response.status}`);
    const repository = response.ok ? await response.json() : null;
    return { problem: findProblem(response.status, repository), expires: response.headers.get('github-authentication-token-expiration') };
  }

  /** Returns the number of the new issue. */
  async open(title, body) {
    try { return (await this.#post('issues', { title, body, labels: ['player-report'] })).number; } catch (error) {
      if (error.status === 403 || error.status === 404) error.problem = 'GITHUB_TOKEN may not write issues. Give it the permission "Issues: read and write".';
      throw error;
    }
  }

  async comment(issue, body) { await this.#post(`issues/${issue}/comments`, { body }); }

  /** Issues that changed since a day, as { issue, state, version }. */
  async issues(since) {
    return (await this.#list(`issues?labels=player-report&state=all&since=${since}T00:00:00Z`)).map(issue => ({ issue: issue.number, ...state(issue) }));
  }

  /** Comments since a day, as { id, issue, body }. A later comment has a larger id. */
  async comments(since) {
    return (await this.#list(`issues/comments?since=${since}T00:00:00Z`)).map(({ id, body, issue_url: url }) => ({ id, issue: Number(url.split('/').pop()), body }));
  }

  async #list(path) {
    const result = [];
    for (let page = 1; page <= maxPages; page++) {
      const part = await this.#call(`${path}&sort=updated&direction=desc&per_page=100&page=${page}`);
      result.push(...part);
      if (part.length < 100) break;
    }
    return result;
  }

  #post(path, data) { return this.#call(path, { method: 'POST', body: JSON.stringify(data) }); }

  async #call(path, options = {}) {
    const response = await this.#request(`/${path}`, options);
    if (!response.ok) throw Object.assign(new Error(`GitHub answered ${response.status}`), { status: response.status });
    return response.json();
  }

  #request(path, options = {}) {
    return fetch(`https://api.github.com/repos/${this.repository}${path}`, {
      ...options,
      headers: {
        authorization: `Bearer ${this.githubToken}`,
        accept: 'application/vnd.github+json',
        'content-type': 'application/json',
        'user-agent': 'tell-the-modder-server',
      },
    });
  }
}

function findProblem(status, repository) {
  if (status === 401) return 'GitHub refuses the secret GITHUB_TOKEN. It is wrong or has expired.';
  if (!repository) return 'GITHUB_TOKEN gives no access to the repository in the variable REPOSITORY.';
  if (!repository.private) return 'The repository in the variable REPOSITORY is public. Reports hold private data of players, so make it private.';
  if (!repository.has_issues) return 'Issues are switched off in the settings of the repository.';
  return null;
}

// How the issue was closed decides the state, so no extra labels are needed for that.
function state({ state, state_reason: reason, labels, milestone }) {
  if (state === 'closed') {
    if (reason === 'duplicate' || reason === 'not_planned') return { state: reason === 'duplicate' ? 'duplicate' : 'declined' };
    return milestone ? { state: 'fixed', version: milestone.title } : { state: 'fixed' };
  }
  const names = labels.map(label => label.name);
  return { state: names.includes('question') ? 'question' : names.includes('accepted') ? 'accepted' : 'received' };
}
