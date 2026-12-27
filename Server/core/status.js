// The public file with the states of all reports. Everybody can read it, so it holds no text of players
// and no readable reply. A player finds the own report with the key that the game made.

/**
 * `recent` holds { id, issue, key } of the stored reports, `issues` and `comments` are answers of the GitHub API.
 * The result has no time in it, so an unchanged file needs no new copy.
 */
export async function statusFile(recent, issues, comments) {
  const states = new Map(issues.map(issue => [issue.number, { issue: issue.number, ...state(issue) }]));
  const written = new Map();
  for (const comment of [...comments].sort((left, right) => left.id - right.id)) {
    const issue = Number(comment.issue_url.split('/').pop());
    written.set(issue, [...written.get(issue) ?? [], comment]);
  }
  for (const [issue, entry] of states) Object.assign(entry, publicEntry(written.get(issue) ?? []));

  const reports = {};
  for (const { id, issue, key } of recent) {
    if (!key || !states.has(issue)) continue;
    const answers = replies(id, written.get(issue) ?? []);
    reports[await reportName(key)] = answers.length ? { issue, replies: await encrypt(key, JSON.stringify(answers)) } : { issue };
  }
  return { schema: 1, issues: [...states.values()].sort((left, right) => right.issue - left.issue), reports };
}

// How the issue was closed on GitHub decides the state, so no extra labels are needed for that.
function state({ state, state_reason: reason, labels, milestone }) {
  if (state === 'closed') {
    if (reason === 'duplicate' || reason === 'not_planned') return { state: reason === 'duplicate' ? 'duplicate' : 'declined' };
    return milestone ? { state: 'fixed', version: milestone.title } : { state: 'fixed' };
  }
  const names = labels.map(label => label.name);
  return { state: names.includes('question') ? 'question' : names.includes('accepted') ? 'accepted' : 'received' };
}

// "/public Title" shows the issue on the website, with an optional GitHub address at the end. The last such comment counts.
function publicEntry(comments) {
  const line = comments.map(({ body }) => body.match(/^\/public[ \t]+(.+)/)?.[1].trim()).filter(Boolean).at(-1);
  if (!line) return {};
  const [, title, link] = line.match(/^(.*?)\s*(https:\/\/github\.com\/\S+)?$/);
  return link ? { title, link } : { title };
}

// "/reply text" goes to every player whose report is in the issue, "/reply 12 text" only to the player of report 12.
// Reports and answers of players start with other words, so a player cannot write a reply.
function replies(id, comments) {
  return comments.flatMap(({ id: comment, body }) => {
    const [, number, text] = body.match(/^\/reply\b[ \t]*(?:(\d{1,12})(?=\s))?\s*([^]*)$/) ?? [];
    return text?.trim() && (number === undefined || Number(number) === id) ? [{ id: comment, text: text.trim() }] : [];
  });
}

const digest = async text => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));

export const reportName = async key => [...(await digest(`name:${key}`)).subarray(0, 16)]
  .map(value => value.toString(16).padStart(2, '0')).join('');

// AES-GCM: 12 bytes nonce, text, 16 bytes tag. The nonce depends on the text, so equal answers give an equal file.
async function encrypt(key, text) {
  const nonce = (await digest(`nonce:${key}:${text}`)).subarray(0, 12);
  const secret = await crypto.subtle.importKey('raw', await digest(`text:${key}`), 'AES-GCM', false, ['encrypt']);
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, secret, new TextEncoder().encode(text));
  return btoa(String.fromCharCode(...nonce, ...new Uint8Array(data)));
}
