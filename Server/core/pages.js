// The pages of the server for people. No scripts, and every text from outside is escaped.

export const escape = text => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const style = `:root{color-scheme:light dark;--line:#8885;--soft:#8881;--own:#2f7de12e;--main:#1f6fd6}
*{box-sizing:border-box}body{font:16px/1.5 system-ui;max-width:56rem;margin:1.5rem auto;padding:0 1rem}a{color:light-dark(#1459b3,#82b7ff)}
pre{margin:.25rem 0 .75rem;padding:.6rem .8rem;border:1px solid var(--line);border-radius:6px;font-size:.85rem;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere}
h1{font-size:1.5rem;margin:.5rem 0;overflow-wrap:anywhere}h2{font-size:1.15rem;margin:.25rem 0 .5rem}h3{font-size:.9rem;margin:.75rem 0 0}small{opacity:.75}summary{cursor:pointer}
textarea,select,input,button{font:inherit;max-width:100%;padding:.4rem .6rem;border:1px solid var(--line);border-radius:6px}textarea{width:100%;min-height:7rem;resize:vertical}
button{padding:.45rem 1.4rem;cursor:pointer}button.main{background:var(--main);border-color:var(--main);color:#fff;font-weight:600}
nav{display:flex;flex-wrap:wrap;gap:.5rem;margin:1rem 0}nav a{padding:.3rem .9rem;border:1px solid var(--line);border-radius:99px;text-decoration:none}nav a[aria-current]{background:var(--main);border-color:var(--main);color:#fff}
table{border-collapse:collapse;width:100%}th{text-align:left;font-size:.85rem;opacity:.75}th,td{border-bottom:1px solid var(--line);padding:.6rem .75rem .6rem 0;vertical-align:top}td:first-child{overflow-wrap:anywhere}td small{display:block}.day{white-space:nowrap}
.state{display:inline-block;padding:.05rem .6rem;border-radius:99px;font-size:.85rem;white-space:nowrap;background:#8883}.received{background:#e0a02055}.accepted{background:#2f7de144}.question{background:#9a5fe044}.fixed{background:#35a05a55}
.told{margin:1rem 0;padding:.6rem 1rem;border:1px solid var(--line);border-radius:12px;max-width:88%;overflow-wrap:anywhere}.told>p{margin:.25rem 0;white-space:pre-wrap}.told.own{margin-left:auto;background:var(--own)}
.answer{border:1px solid var(--line);border-radius:12px;padding:1rem;margin:1.5rem 0;background:var(--soft)}.row{display:flex;flex-wrap:wrap;gap:.75rem 1rem;align-items:end;margin:.75rem 0}.row label{display:grid;font-size:.85rem}
@media(max-width:40rem){thead{display:none}tr{display:block;border-bottom:1px solid var(--line);padding:.6rem 0}td{display:inline-block;border:0;padding:0 .6rem 0 0}td:first-child{display:block}.told{max-width:96%}}`;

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
