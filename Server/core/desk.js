// The tracker for authors who do not use GitHub. The reports stay in the database of the server,
// and the author reads and answers them on pages of the server. A channel brings the links to these pages.
import { sign } from './keys.js';

const maxListed = 200;
// Nobody deletes here by hand, so old texts of players go by themselves.
const keptDays = 365;

const today = (shift = 0) => new Date(Date.now() + shift * 86400000).toISOString().slice(0, 10);

export const states = {
  received: 'Received', accepted: 'Accepted', question: 'Waiting for the player', fixed: 'Fixed', declined: 'Declined', duplicate: 'Duplicate',
};

export const closed = ['fixed', 'declined', 'duplicate'];

export class Desk {
  constructor(reports) { this.reports = reports; }

  // The server shows the issues itself.
  pages = true;
  place = 'server';

  async check() { return { problem: null }; }

  open(title, body) { return this.reports.addIssue(today(), title, body); }

  comment(issue, body) { return this.reports.addComment(today(), issue, body); }

  async issues(since) {
    return (await this.reports.issues(since, 1000)).map(({ id, state, version }) => ({ issue: id, state, ...version && { version } }));
  }

  comments(since) { return this.reports.comments(since); }

  read(issue) { return this.reports.readIssue(issue, this.place); }

  /** `shown` is open, closed or all. */
  async list(shown) {
    const chosen = Object.keys(states).filter(state => shown === 'all' || closed.includes(state) === (shown === 'closed'));
    return { issues: await this.reports.listIssues(chosen, this.place, maxListed), counts: await this.reports.countIssues() };
  }

  setState(issue, state, version) { return this.reports.setState(today(), issue, state, state === 'fixed' && version || null); }

  clear(issue) { return this.reports.clearIssue(issue); }

  forget() { return this.reports.clearIssues(today(-keptDays)); }
}

// Who has the link may read and answer. The link to one issue does not open the others.
export const issueKey = (context, issue) => sign(context, `issue:${issue}`);
export const listKey = context => sign(context, 'issues');
export const issueLink = async (context, origin, issue) => `${origin}/issues/${issue}?key=${await issueKey(context, issue)}`;
export const listLink = async (context, origin, shown) => `${origin}/issues?${shown ? `show=${shown}&` : ''}key=${await listKey(context)}`;
/** For who may open the list too: the page of the issue then leads back to it. */
export const issueLinkInList = async (context, origin, issue) => `${await issueLink(context, origin, issue)}&all=${await listKey(context)}`;
