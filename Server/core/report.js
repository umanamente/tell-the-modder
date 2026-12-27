// Validation and text of a report. No network or storage here.

const limits = {
  text: 4000, contact: 100, steam: 150, mod: 100, modVersion: 40, gameVersion: 60, system: 100,
  language: 60, selected: 200, firstError: 6000, summary: 20000, fingerprint: 64,
};

export function parseReport(data) {
  if (data === null || typeof data !== 'object' || Array.isArray(data)) return null;
  if (data.schema !== 1) return null;
  const report = {};
  for (const [name, limit] of Object.entries(limits)) {
    const value = data[name] ?? '';
    if (typeof value !== 'string') return null;
    // Control characters other than tab and line feed have no use in a report.
    report[name] = value.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').slice(0, limit).trim();
  }
  if (!/^[0-9a-f]{0,64}$/.test(report.fingerprint)) return null;
  if (!report.text && !report.firstError) return null;
  // The game makes this key. Only the player and the server know it.
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(data.key ?? '')) return null;
  report.key = data.key;
  return report;
}

// Players write this text. Inside a fence GitHub renders no links, images or mentions.
export function fence(text) {
  const longest = Math.max(2, ...(text.match(/`+/g) ?? []).map(run => run.length));
  const marks = '`'.repeat(longest + 1);
  return `${marks}text\n${text}\n${marks}`;
}

export function issueTitle(id, report) {
  const source = report.text || report.firstError;
  const line = source.split('\n')[0].replace(/[@#<>`[\]]/g, ' ').replace(/\s+/g, ' ').trim();
  return `[${id}] ${line.length > 80 ? line.slice(0, 79) + '…' : line || 'Report'}`;
}

export function issueBody(id, report, archiveUrl) {
  const facts = [
    ['Mod', `${report.mod} ${report.modVersion}`.trim()], ['Game', report.gameVersion], ['System', report.system],
    ['Language', report.language], ['Selected', report.selected], ['Contact', report.contact], ['Steam', report.steam],
  ].filter(([, value]) => value).map(([name, value]) => `${name}: ${value.replace(/\n/g, ' ')}`).join('\n');
  const parts = [`Report ${id}`];
  if (report.text) parts.push('### What happened', fence(report.text));
  if (facts) parts.push('### Game', fence(facts));
  if (report.firstError) parts.push('### First error', fence(report.firstError));
  if (report.summary) parts.push('<details><summary>Summary</summary>\n', fence(report.summary), '\n</details>');
  parts.push(`[Files of the report](${archiveUrl}). The link answers 404 if the player's upload did not finish or the files have expired.`);
  return parts.join('\n\n');
}

export function answerBody(id, text) {
  return `Answer from the player of report ${id}\n\n${fence(text.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, ''))}`;
}
