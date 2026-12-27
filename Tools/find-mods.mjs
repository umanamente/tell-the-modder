// Finds the GitHub repositories of Workshop mods and writes Mod/Database/Found.xml.
// A repository belongs to a mod when its About/PublishedFileId.txt holds the Workshop number.
// Reads public data only. Needs the GitHub command line tool, signed in: node Tools/find-mods.mjs
import { execFile } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { promisify } from 'node:util';
const run = promisify(execFile);

const fields = `nameWithOwner hasIssuesEnabled isArchived isFork stargazerCount pushedAt
  id: object(expression: "HEAD:About/PublishedFileId.txt") { ... on Blob { text } }
  about: object(expression: "HEAD:About/About.xml") { ... on Blob { text } }`;

async function search(words, from, to, after) {
  const query = `{ search(type: REPOSITORY, first: 50, query: ${JSON.stringify(`${words} created:${day(from)}..${day(to)}`)}${after ? `, after: "${after}"` : ''}) {
    repositoryCount pageInfo { hasNextPage endCursor } nodes { ... on Repository { ${fields} } } } }`;
  for (let attempt = 1; ; attempt++) {
    try {
      const { stdout } = await run('gh', ['api', 'graphql', '-f', `query=${query}`], { maxBuffer: 1 << 28 });
      return JSON.parse(stdout).data.search;
    } catch (e) {
      if (attempt === 4) throw e;
      await new Promise(done => setTimeout(done, 5000 * attempt));
    }
  }
}

const day = time => new Date(time).toISOString().slice(0, 10), oneDay = 86400000;
const repositories = new Map();

// GitHub shows at most 1000 results, so a long period is split until each part fits.
async function collect(words, from, to) {
  let page = await search(words, from, to);
  if (page.repositoryCount > 1000 && to - from > oneDay) {
    const middle = from + Math.floor((to - from) / 2 / oneDay) * oneDay;
    await collect(words, from, middle);
    return collect(words, middle + oneDay, to);
  }
  for (;;) {
    for (const found of page.nodes) if (found.nameWithOwner) repositories.set(found.nameWithOwner, found);
    if (!page.pageInfo.hasNextPage) return;
    page = await search(words, from, to, page.pageInfo.endCursor);
  }
}

const start = Date.UTC(2013, 0, 1), years = [];
for (let from = start; from < Date.now(); from += 366 * oneDay) years.push([from, Math.min(from + 365 * oneDay, Date.now())]);
// Two at a time stays below the limits of GitHub.
const queue = years.flatMap(([from, to]) => [['rimworld in:name,description,topics,readme', from, to]]);
await Promise.all([1, 2].map(async () => { for (let next; (next = queue.shift());) await collect(...next); }));

const text = (xml, tag) => xml?.replace(/<!--[^]*?-->/g, '').match(new RegExp(`<ModMetaData[^]*?<${tag}>\\s*([^<]*?)\\s*</${tag}>`, 'i'))?.[1] ?? '';
const mods = new Map();
for (const repository of repositories.values()) {
  // Templates hold numbers such as 0000000000 and 123456789.
  const steam = repository.id?.text?.match(/^\uFEFF?\s*(?!123456789)([1-9]\d{6,11})\s*$/)?.[1];
  if (!steam || repository.isFork) continue;
  (mods.get(steam) ?? mods.set(steam, []).get(steam)).push(repository);
}

const lines = [];
for (const [steam, all] of [...mods].sort((a, b) => a[0] - b[0])) {
  // Copies of a repository hold the same number. The one with the most stars is the original.
  all.sort((a, b) => b.stargazerCount - a.stargazerCount || (a.pushedAt < b.pushedAt ? 1 : -1));
  const { nameWithOwner, about, hasIssuesEnabled, isArchived } = all[0];
  const issues = hasIssuesEnabled && !isArchived ? '' : ' issues="closed"';
  // An entity of the source stays as it is.
  lines.push(`  <mod steam="${steam}" package="${text(about?.text, 'packageId')}" github="${nameWithOwner}"${issues} name="${text(about?.text, 'name').replaceAll('"', '&quot;')}" />`);
}
writeFileSync(new URL('../Mod/Database/Found.xml', import.meta.url), `<?xml version="1.0" encoding="utf-8"?>\n<!-- Written by Tools/find-mods.mjs. Corrections go into Corrections.xml. -->\n<mods>\n${lines.join('\n')}\n</mods>\n`);
console.log(`${repositories.size} repositories, ${lines.length} mods, ${[...mods.values()].filter(all => all.length > 1).length} with copies, ${lines.filter(line => line.includes('closed')).length} without issues`);
