// Finds the GitHub repositories of Workshop mods and writes Mod/Database/Found.xml.
// Reads public data only. Needs the GitHub command line tool, signed in: node Tools/find-mods.mjs
// "--cached" reuses the answers of the last run from .local/found and only matches them again.
//
// A repository belongs to a mod in one of these cases:
//   1. Its About/PublishedFileId.txt holds the Workshop number.
//   2. The Workshop page links to it, and its About.xml has the package id of the mod. Without a readable About.xml the names must agree.
//   3. Its About.xml has the package id of the mod, and the same Steam author has another mod of the same GitHub owner from case 1 or 2.
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { promisify } from 'node:util';
const run = promisify(execFile), wait = time => new Promise(done => setTimeout(done, time));
const cache = new URL('../.local/found/', import.meta.url);
mkdirSync(cache, { recursive: true });

async function cached(name, make) {
  const file = new URL(name + '.json', cache);
  if (process.argv.includes('--cached') && existsSync(file)) return JSON.parse(readFileSync(file, 'utf8'));
  const made = await make();
  writeFileSync(file, JSON.stringify(made));
  return made;
}

async function patiently(work) {
  for (let attempt = 1; ; attempt++) {
    try { return await work(); } catch (e) {
      if (attempt === 5) throw e;
      await wait(5000 * attempt);
    }
  }
}

const split = (list, size) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, i * size + size));

// ---- GitHub ----

const fields = `nameWithOwner hasIssuesEnabled isArchived isFork stargazerCount pushedAt
  id: object(expression: "HEAD:About/PublishedFileId.txt") { ... on Blob { text } }
  about: object(expression: "HEAD:About/About.xml") { ... on Blob { text } }`;

// The tool ends with an error when one of many repositories is gone, but prints the answer for the others.
const graph = query => patiently(async () => {
  const { stdout } = await run('gh', ['api', 'graphql', '-f', `query=${query}`], { maxBuffer: 1 << 28 }).catch(e => { if (e.stdout?.includes('"data":{')) return e; throw e; });
  return JSON.parse(stdout).data;
});

const day = time => new Date(time).toISOString().slice(0, 10), oneDay = 86400000;

async function searchRepositories() {
  const found = new Map();
  const search = async (from, to, after) => (await graph(`{ search(type: REPOSITORY, first: 50, query: "rimworld in:name,description,topics,readme created:${day(from)}..${day(to)}"${after ? `, after: "${after}"` : ''}) {
    repositoryCount pageInfo { hasNextPage endCursor } nodes { ... on Repository { ${fields} } } } }`)).search;
  // GitHub shows at most 1000 results, so a long period is split until each part fits.
  async function collect(from, to) {
    let page = await search(from, to);
    if (page.repositoryCount > 1000 && to - from > oneDay) {
      const middle = from + Math.floor((to - from) / 2 / oneDay) * oneDay;
      await collect(from, middle);
      return collect(middle + oneDay, to);
    }
    for (;;) {
      for (const repository of page.nodes) if (repository.nameWithOwner) found.set(repository.nameWithOwner, repository);
      if (!page.pageInfo.hasNextPage) return;
      page = await search(from, to, page.pageInfo.endCursor);
    }
  }
  const queue = [];
  for (let from = Date.UTC(2013, 0, 1); from < Date.now(); from += 366 * oneDay) queue.push([from, Math.min(from + 365 * oneDay, Date.now())]);
  // Two at a time stays below the limits of GitHub.
  await Promise.all([1, 2].map(async () => { for (let next; (next = queue.shift());) await collect(...next); }));
  return [...found.values()];
}

const named = (name, inner) => { const [owner, repository] = name.split('/'); return `repository(owner: ${JSON.stringify(owner)}, name: ${JSON.stringify(repository)}) { ${inner} }`; };

/** All repositories of the given owners. Many mods do not mention the game there, so the search misses them. */
async function readOwners(owners) {
  const found = [];
  for (const login of owners) {
    for (let after = null; ;) {
      const page = (await graph(`{ repositoryOwner(login: ${JSON.stringify(login)}) { repositories(first: 50, ownerAffiliations: OWNER, privacy: PUBLIC, isFork: false${after ? `, after: "${after}"` : ''}) {
        pageInfo { hasNextPage endCursor } nodes { ${fields} } } } }`)).repositoryOwner?.repositories;
      found.push(...(page?.nodes ?? []).filter(repository => repository?.about));
      if (!page?.pageInfo.hasNextPage) break;
      after = page.pageInfo.endCursor;
    }
  }
  return found;
}

/** Reads repositories by name. Some keep the mod in a folder, so About.xml is also looked for one level down. */
async function readRepositories(names) {
  const found = [];
  for (const part of split(names, 25)) {
    const answer = await graph(`{ ${part.map((name, i) => `r${i}: ${named(name, fields + ' root: object(expression: "HEAD:") { ... on Tree { entries { name type } } }')}`).join('\n')} }`);
    part.forEach((name, i) => { if (answer[`r${i}`]) found.push({ asked: name, ...answer[`r${i}`] }); });
  }
  for (const repository of found) {
    const folders = (repository.root?.entries ?? []).filter(entry => entry.type === 'tree' && !entry.name.startsWith('.')).map(entry => entry.name);
    delete repository.root;
    if (repository.about || folders.length === 0 || folders.length > 60) continue;
    const answer = await graph(`{ r: ${named(repository.nameWithOwner, folders.map((name, i) => `f${i}: object(expression: ${JSON.stringify(`HEAD:${name}/About/About.xml`)}) { ... on Blob { text } }`).join(' '))} }`);
    repository.inside = Object.values(answer.r ?? {}).filter(Boolean).map(file => file.text);
  }
  return found;
}

// ---- Steam ----

/** All mods with a package id. The list is public domain (CC0), the details come from the open interface of Steam. */
async function readWorkshop() {
  const { stdout } = await run('gh', ['api', 'repos/RimSort/Steam-Workshop-Database/contents/steamDB.json', '-H', 'Accept: application/vnd.github.raw'], { maxBuffer: 1 << 28 });
  const known = Object.entries(JSON.parse(stdout).database).filter(([, mod]) => mod.packageId && !mod.appid);
  const mods = [];
  for (const part of split(known, 100)) {
    const body = new URLSearchParams({ itemcount: part.length });
    part.forEach(([steam], i) => body.set(`publishedfileids[${i}]`, steam));
    const answer = await patiently(async () => {
      const response = await fetch('https://api.steampowered.com/ISteamRemoteStorage/GetPublishedFileDetails/v1/', { method: 'POST', body });
      if (!response.ok) throw new Error(`Steam answered ${response.status}`);
      return response.json();
    });
    for (const item of answer.response.publishedfiledetails) {
      if (item.result !== 1) continue;
      const { packageId, name } = Object.fromEntries(part)[item.publishedfileid];
      const links = [...(item.description ?? '').matchAll(/github\.com\/([\w-]+\/[\w.-]*[\w-])/gi)].map(match => match[1].replace(/\.git$/i, ''));
      mods.push({ steam: item.publishedfileid, package: packageId, name: name || item.title, author: item.creator, users: item.subscriptions ?? 0, links: [...new Set(links)] });
    }
    // Steam blocks callers that hurry.
    await wait(1500);
  }
  return mods;
}

// ---- Which repository belongs to which mod ----

// Lists such as the dependencies hold package ids of other mods.
const text = (xml, tag) => xml?.replace(/<!--[^]*?-->/g, '').replace(/<([\w.]+)>\s*<li\b[^]*?<\/\1>/gi, '').match(new RegExp(`<ModMetaData[^]*?<${tag}>\\s*([^<]*?)\\s*</${tag}>`, 'i'))?.[1] ?? '';
const packages = repository => [repository.about?.text, ...(repository.inside ?? [])].map(xml => text(xml, 'packageId').toLowerCase()).filter(Boolean);
const owner = repository => repository.nameWithOwner.split('/')[0].toLowerCase();
// Copies of a repository hold the same files. The one with the most stars is the original.
const best = all => all.toSorted((a, b) => b.stargazerCount - a.stargazerCount || (a.pushedAt < b.pushedAt ? 1 : -1))[0];
const group = (list, key) => { const groups = new Map(); for (const item of list) for (const name of [key(item)].flat()) (groups.get(name) ?? groups.set(name, []).get(name)).push(item); return groups; };

const [repositories, workshop] = await Promise.all([cached('repositories', searchRepositories), cached('workshop', readWorkshop)]);
const linkedNames = [...new Map(workshop.flatMap(mod => mod.links).map(name => [name.toLowerCase(), name])).values()];
const linked = new Map((await cached('linked', () => readRepositories(linkedNames))).map(repository => [repository.asked.toLowerCase(), repository]));

const found = new Map();
const add = (steam, repository, how, name, id) => found.has(steam) || found.set(steam, { repository, how, name, package: id });

// Templates hold numbers such as 0000000000 and 123456789.
const number = repository => repository.id?.text?.match(/^\uFEFF?\s*(?!123456789)([1-9]\d{6,11})\s*$/)?.[1];
const unique = list => [...new Map(list.map(repository => [repository.nameWithOwner, repository])).values()].filter(repository => !repository.isFork);
const own = unique([...repositories, ...linked.values()]);
const pages = new Map(workshop.map(mod => [mod.steam, mod]));
const sharing = group(workshop, mod => mod.package.toLowerCase());
const plain = name => name.toLowerCase().replace(/rimworld|continued|fork|[^a-z0-9]/g, '');

function links(mod) {
  // The page of a continued mod also thanks the first author, whose files have the same package id.
  if (sharing.get(mod.package.toLowerCase()).length > 1) return [];
  const all = mod.links.map(name => linked.get(name.toLowerCase())).filter(Boolean);
  const exact = all.filter(repository => packages(repository).includes(mod.package.toLowerCase()));
  if (exact.length) return exact;
  const name = plain(mod.name);
  return name.length < 5 ? [] : all.filter(repository => packages(repository).length === 0 && plain(repository.nameWithOwner.split('/')[1]).includes(name));
}

const numbered = group(own.filter(number), number);
for (const mod of workshop) {
  const onPage = links(mod), both = onPage.filter(repository => number(repository) === mod.steam);
  // The page knows better than the number of stars. The author may also work in a fork.
  if (onPage.length) add(mod.steam, best(both.length ? both : onPage), 'page', mod.name, mod.package);
}
for (const [steam, all] of numbered) add(steam, best(all), 'number', text(best(all).about?.text, 'name') || pages.get(steam)?.name || '', text(best(all).about?.text, 'packageId'));

const accounts = new Set([...found].filter(([steam]) => pages.has(steam)).map(([steam, { repository }]) => `${pages.get(steam).author} ${owner(repository)}`));
const waiting = new Set(workshop.filter(mod => !found.has(mod.steam) && mod.users >= 1000).map(mod => mod.author));
const owners = [...new Set([...accounts].map(pair => pair.split(' ')).filter(([author]) => waiting.has(author)).map(([, login]) => login))];
const byPackage = group(unique([...own, ...await cached('owners', () => readOwners(owners))]), packages);
for (const mod of workshop) {
  const same = (byPackage.get(mod.package.toLowerCase()) ?? []).filter(repository => accounts.has(`${mod.author} ${owner(repository)}`));
  if (same.length) add(mod.steam, best(same), 'author', mod.name, mod.package);
}

// A number alone is no proof, because a copy of a repository keeps it. The links on the page prove an account, and so does
// the only repository with the number and the package id of a mod. Then the other mods of this account are sure too.
const account = (steam, { repository }) => `${pages.get(steam)?.author} ${owner(repository)}`;
const proved = new Map([...found].filter(([steam, { repository, how }]) => {
  const page = pages.get(steam);
  return page && (how === 'page' || page.links.some(name => name.split('/')[0].toLowerCase() === owner(repository))
    || how === 'number' && page.links.length === 0 && numbered.get(steam).length === 1 && packages(repository).includes(page.package.toLowerCase()));
}).map(([steam, mod]) => [account(steam, mod), owner(mod.repository)]));
const provedOwners = new Set(proved.values());
// Without the page nobody knows the Steam author.
const sure = (steam, mod) => pages.has(steam) ? proved.has(account(steam, mod)) : provedOwners.has(owner(mod.repository)) && numbered.get(steam).length === 1;

const escaped = value => value.replace(/&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[\da-f]+);)/gi, '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');
const lines = [...found].sort((a, b) => a[0] - b[0]).map(([steam, mod]) =>
  `  <mod steam="${steam}" package="${escaped(mod.package)}" github="${mod.repository.nameWithOwner}"${mod.repository.hasIssuesEnabled && !mod.repository.isArchived ? '' : ' issues="closed"'}${sure(steam, mod) ? '' : ' sure="no"'} name="${escaped(mod.name)}" />`);
writeFileSync(new URL('../Mod/Database/Found.xml', import.meta.url), `<?xml version="1.0" encoding="utf-8"?>\n<!-- Written by Tools/find-mods.mjs. Corrections go into Corrections.xml. -->\n<mods>\n${lines.join('\n')}\n</mods>\n`);

const count = how => [...found.values()].filter(mod => mod.how === how).length;
console.log(`${repositories.length} repositories, ${workshop.length} mods in the Workshop, ${linked.size} linked repositories, ${owners.length} owners`);
console.log(`${lines.length} mods with a repository: ${count('page')} by the page, ${count('number')} by the number, ${count('author')} by the author; ${lines.filter(line => line.includes('issues="closed"')).length} without issues, ${lines.filter(line => line.includes('sure="no"')).length} not sure`);
const popular = workshop.toSorted((a, b) => b.users - a.users);
for (const size of [100, 500, 1000]) console.log(`of the ${size} most popular: ${popular.slice(0, size).filter(mod => found.has(mod.steam)).length}`);
writeFileSync(new URL('missing.txt', cache), popular.filter(mod => !found.has(mod.steam)).slice(0, 300).map(mod => [mod.steam, mod.users, mod.package, mod.name, mod.links.join(' ')].join('\t')).join('\n'));
