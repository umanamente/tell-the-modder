// The pages where the author reads and answers reports, for the tracker in desk.js.
import { closed, states } from './desk.js';
import { escape, page } from './pages.js';

/** Takes our own texts from report.js apart. What a player wrote stands in fences and stays as it is. */
export function readText(text) {
  const parts = [], links = [];
  let title = '', marks = null, block = [];
  for (const line of text.split('\n')) {
    if (marks) {
      if (line !== marks) { block.push(line); continue; }
      parts.push({ title, text: block.join('\n') });
      marks = null;
      block = [];
    } else if (/^`{3,}text$/.test(line)) marks = line.slice(0, -4);
    else if (line.startsWith('### ')) title = line.slice(4);
    else if (line.startsWith('<details><summary>')) title = 'Summary';
    else links.push(...[...line.matchAll(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g)].map(([, title, url]) => ({ title, url })));
  }
  if (marks) parts.push({ title, text: block.join('\n') });
  return { parts, links };
}

// Who wrote a text of an issue: a report, an answer of its player, or an answer of the author.
function readEntry({ day, body }) {
  const own = body.match(/^\/reply\b[ \t]*(\d{1,12})?\s+([^]*)$/);
  if (own) return { day, kind: 'own', number: own[1], text: own[2] };
  const { parts, links } = readText(body);
  const answer = body.match(/^Answer from the player of report (\d+)\n/);
  if (answer) return { day, kind: 'answer', number: answer[1], text: parts[0]?.text ?? '' };
  const isText = ({ title }) => title === 'What happened';
  return { day, kind: 'report', number: body.match(/^Report (\d+)\n/)?.[1], text: parts.find(isText)?.text ?? '', parts: parts.filter(part => !isText(part)), links };
}

const showPart = ({ title, text }) => `<h3>${escape(title)}</h3><pre>${escape(text)}</pre>`;
const fold = (title, parts) => parts.length ? `<details><summary>${title}</summary>${parts.map(showPart).join('')}</details>` : '';

function showEntry({ day, kind, number, text, parts, links }, index, entries) {
  const several = entries.some(entry => entry.kind === 'report' && entry.number !== entries[0].number);
  const who = kind === 'own' ? `You to ${number ? `the player of report ${number}` : several ? 'all players with this problem' : 'the player'}`
    : kind === 'answer' ? `Player of report ${number} answered`
      : index ? `Report ${number}, the same error from another player` : `Report ${number}`;
  const last = index === entries.length - 1 ? ' id="last"' : '';
  let more = '';
  if (kind === 'report') {
    // The first report shows its facts at once. In the next ones the error is the same.
    const open = index ? [] : parts.filter(({ title }) => title !== 'Summary');
    more = open.map(showPart).join('') + fold(index ? 'Game and error' : 'Summary', parts.filter(part => !open.includes(part)))
      + links.map(({ title, url }) => `<p><a href="${escape(url)}">${escape(title)}</a> <small>until they expire</small></p>`).join('');
  }
  return `<article class="told${kind === 'own' ? ' own' : ''}"${last}><small>${escape(who)}${day ? `, ${escape(day)}` : ''}</small>${text ? `<p>${escape(text)}</p>` : ''}${more}</article>`;
}

const showState = (state, version) => `<span class="state ${escape(state)}">${escape(states[state] ?? state)}${version ? ` in ${escape(version)}` : ''}</span>`;
const options = (list, chosen) => list.map(([value, text]) => `<option value="${escape(value)}"${value === chosen ? ' selected' : ''}>${escape(text)}</option>`).join('');

/** `all` is the address of the list, for a reader who may open it. */
export function issuePage({ title, body, state, version, created, mod, comments }, all) {
  const back = all ? `<nav><a href="${escape(all)}">All reports</a></nav>` : '';
  if (!body) return page('Deleted', `${back}<h1>This report is deleted</h1>`);
  const entries = [{ day: created, body }, ...comments].map(readEntry);
  const numbers = entries.filter(({ kind }) => kind === 'report').map(({ number }) => number);
  // An answer to a question of one player is not for the others.
  const last = entries.findLast(({ kind }) => kind !== 'report');
  const receivers = [['', 'All players with this problem'], ...numbers.map(number => [number, `Only the player of report ${number}`])];
  return page(title, `${back}<h1>${escape(title)}</h1>
<p>${showState(state, version)} <small>${escape(mod ?? '')}</small></p>
${entries.map(showEntry).join('\n')}
<form class="answer" method="post"><input type="hidden" name="action" value="save">
<h2>Answer the player</h2>
<textarea name="text" maxlength="4000" placeholder="Leave it empty to change only the state" aria-label="Answer"></textarea>
<div class="row">${numbers.length > 1 ? `<label>For <select name="report">${options(receivers, last?.number ?? '')}</select></label>` : ''}
<label>State <select name="state">${options(Object.entries(states), state)}</select></label>
<label>Fixed in version <input name="version" maxlength="40" size="12" value="${escape(version ?? '')}" placeholder="can stay empty"></label>
<button class="main">Send</button></div>
<small>The player sees the answer and the state in the game, at a start one or two hours later.</small></form>
<details><summary>Delete this report</summary><form method="post"><input type="hidden" name="action" value="delete">
<p>The texts of the players and your answers go away for good. The files of a report go away by themselves.</p><button>Delete</button></form></details>`);
}

/** `issues` with `link`, `counts` by state, `links` to the three lists, `shown` is one of them. */
export function listPage({ issues, counts }, links, shown) {
  const sum = names => names.reduce((total, name) => total + (counts[name] ?? 0), 0);
  const all = Object.keys(states);
  const numbers = { open: sum(all.filter(state => !closed.includes(state))), closed: sum(closed), all: sum(all) };
  const tabs = [['open', 'Open'], ['closed', 'Closed'], ['all', 'All']].map(([name, text]) =>
    `<a href="${escape(links[name])}"${name === shown ? ' aria-current="page"' : ''}>${text} ${numbers[name]}</a>`);
  const rows = issues.map(({ day, title, state, version, mod, reports, answered, link }) => `<tr><td><a href="${escape(link)}">${escape(title)}</a>
<small>${[mod, reports > 1 && `${reports} players`].filter(Boolean).map(escape).join(', ')}</small></td>
<td>${showState(state, version)}${answered && !closed.includes(state) ? '<small><b>The player answered</b></small>' : ''}</td><td class="day">${escape(day)}</td></tr>`);
  const table = `<table><thead><tr><th>Report</th><th>State</th><th>Last change</th></tr></thead><tbody>${rows.join('\n')}</tbody></table>`;
  const cut = issues.length < numbers[shown] ? `<p><small>The newest ${issues.length} of ${numbers[shown]}.</small></p>` : '';
  return page('Reports', `<h1>Reports</h1><nav>${tabs.join('')}</nav>${rows.length ? table + cut : `<p>There are no ${shown === 'all' ? '' : `${shown} `}reports.</p>`}`);
}
