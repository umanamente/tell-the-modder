// The pages of the server for people. No scripts, and every text from outside is escaped.
import { states } from './desk.js';

export const escape = text => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const style = `:root{color-scheme:light dark}body{font:16px/1.5 system-ui;max-width:46rem;margin:2rem auto;padding:0 1rem}
pre{padding:.75rem 1rem;border:1px solid #8886;border-radius:6px;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere}
section{border:1px solid #8886;border-radius:8px;padding:.25rem 1rem 1rem;margin:1rem 0}h1{font-size:1.5rem;overflow-wrap:anywhere}h2{font-size:1.15rem}h3{font-size:1rem;margin-bottom:.25rem}
textarea,select,input,button{font:inherit;box-sizing:border-box;max-width:100%}textarea{width:100%;min-height:6rem}button{padding:.35rem 1rem}label{display:block;margin:.5rem 0}
table{border-collapse:collapse;width:100%}td{border-top:1px solid #8886;padding:.4rem .5rem .4rem 0;vertical-align:top}small{opacity:.75}`;

export function page(title, body, status = 200) {
  return new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="robots" content="noindex"><title>${escape(title)}</title>
<style>${style}</style>${body}</html>`, {
    status,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
      // The address of a page holds its key.
      'referrer-policy': 'no-referrer',
      'cache-control': 'private, no-store',
    },
  });
}

/** Our own texts from report.js as HTML. Everything else is shown as it is. */
export function render(text) {
  const result = [];
  let marks = null, block = [];
  for (const line of text.split('\n')) {
    if (marks) {
      if (line !== marks) { block.push(line); continue; }
      result.push(`<pre>${escape(block.join('\n'))}</pre>`);
      marks = null;
      block = [];
    } else if (/^`{3,}text$/.test(line)) marks = line.slice(0, -4);
    else if (line.startsWith('### ')) result.push(`<h3>${escape(line.slice(4))}</h3>`);
    else if (line === '<details><summary>Summary</summary>' || line === '</details>') result.push(line);
    else if (line.trim()) result.push(`<p>${escape(line).replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2">$1</a>')}</p>`);
  }
  if (marks) result.push(`<pre>${escape(block.join('\n'))}</pre>`);
  return result.join('\n');
}

const answered = body => body.match(/^\/reply\b[ \t]*(\d{1,12})?\s+([^]*)$/);

function renderComment({ day, body }) {
  const [, number, text] = answered(body) ?? [];
  if (text === undefined) return `<section><small>${escape(day)}</small>${render(body)}</section>`;
  return `<section><small>${escape(day)}</small><h3>Your answer to ${number ? `the player of report ${number}` : 'all players with this problem'}</h3><pre>${escape(text)}</pre></section>`;
}

const options = (list, chosen) => list.map(([value, text]) => `<option value="${escape(value)}"${value === chosen ? ' selected' : ''}>${escape(text)}</option>`).join('');

export function issuePage({ id, title, body, state, version, comments }) {
  if (!body) return page('Deleted', '<h1>This report is deleted</h1>');
  const numbers = [body, ...comments.map(comment => comment.body)].map(text => text.match(/^Report (\d+)\n/)?.[1]).filter(Boolean);
  const receivers = [['', 'All players with this problem'], ...numbers.map(number => [number, `Only the player of report ${number}`])];
  return page(title, `<h1>${escape(title)}</h1>
<section>${render(body)}</section>
${comments.map(renderComment).join('\n')}
<section><h2>Answer the player</h2><form method="post"><input type="hidden" name="action" value="reply">
<label><textarea name="text" required maxlength="4000" aria-label="Answer"></textarea></label>
${numbers.length > 1 ? `<label>For <select name="report">${options(receivers, '')}</select></label>` : ''}
<button>Send</button> <small>The player sees the answer in the game, at a start one or two hours later.</small></form></section>
<section><h2>State</h2><form method="post"><input type="hidden" name="action" value="state">
<label>The player sees <select name="state">${options(Object.entries(states), state)}</select></label>
<label>Fixed in version <input name="version" maxlength="40" value="${escape(version ?? '')}"> <small>can stay empty</small></label>
<button>Save</button></form></section>
<details><summary>Delete this report</summary><form method="post"><input type="hidden" name="action" value="delete">
<p>The texts of the players and your answers go away for good. The files of a report go away by themselves.</p><button>Delete</button></form></details>`);
}

/** `issues` with `link`. */
export function listPage(issues) {
  const rows = issues.map(({ day, title, state, version, link }) =>
    `<tr><td>${title ? `<a href="${escape(link)}">${escape(title)}</a>` : 'Deleted'}</td><td>${escape(states[state] ?? state)}${version ? ` in ${escape(version)}` : ''}</td><td>${escape(day)}</td></tr>`);
  return page('Reports', `<h1>Reports</h1>${rows.length ? `<table>${rows.join('\n')}</table>` : '<p>There are no reports yet.</p>'}`);
}

export function setupPage({ problem, channels = {} }, origin) {
  const broken = Object.entries(channels).filter(([, channel]) => channel.problem && channel.problem !== problem)
    .map(([name, channel]) => `<li>${escape(name)}: ${escape(channel.problem)}</li>`);
  const text = problem
    ? `<h1>One step is missing</h1><p>${escape(problem)}</p>`
    : `<h1>The server is ready</h1><p>Add this line to <code>About/TellTheModder.xml</code> of your mod:</p><pre>${escape(`<server>${origin}</server>`)}</pre>`;
  const more = broken.length ? `<h2>${problem ? 'Also' : 'One channel'} does not work</h2><ul>${broken.join('')}</ul>` : '';
  const how = problem || more ? '<p>Change it in the settings of the server and reload this page after a minute.</p>' : '';
  return page('Tell the Modder server', text + more + how);
}
