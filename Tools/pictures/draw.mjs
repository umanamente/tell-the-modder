/**
 * The picture in the description of the Workshop page, in every language of Steam.
 *
 *   npm ci --prefix Tools/pictures
 *   node Tools/pictures/draw.mjs [german]   write Site/steam/<language>.svg
 *
 * The captions are the texts "picture.…" in Steam/texts, the words in the drawn windows come from the mod's own translation.
 * Steam shows pictures at most 630 pixels wide. Text becomes shapes, because an SVG inside <img> cannot load fonts.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';
import * as hb from 'harfbuzzjs';

const read = file => readFileSync(new URL(file, import.meta.url));
const json = file => JSON.parse(read(file));
const languages = json('../../Steam/languages.json');
const color = { mint: '#84dfca', shade: '#6fd0ba', ink: '#12171c', window: '#15191d', field: '#22282d', line: '#4b5a62', yellow: '#f3c765', white: '#f2f6f5', soft: '#7d8b91' };
const round = value => +value.toFixed(2);

// Fonts

const own = { schinese: 'noto-sans-sc', tchinese: 'noto-sans-tc', japanese: 'noto-sans-jp', koreana: 'noto-sans-kr', thai: 'noto-sans-thai' };
const families = new Map(), fonts = new Map();

/** Turns a WOFF file into the OpenType file inside it. */
function unpack(woff) {
  const count = woff.readUInt16BE(12), head = Buffer.alloc(12 + 16 * count), tables = [];
  let offset = head.length;
  woff.copy(head, 0, 4, 8);
  head.writeUInt16BE(count, 4);
  for (let i = 0; i < count; i++) {
    const from = 44 + 20 * i, to = 12 + 16 * i;
    const [start, packed, size] = [4, 8, 12].map(place => woff.readUInt32BE(from + place));
    const raw = woff.subarray(start, start + packed), padding = -size & 3;
    woff.copy(head, to, from, from + 4);
    woff.copy(head, to + 4, from + 16, from + 20);
    head.writeUInt32BE(offset, to + 8);
    head.writeUInt32BE(size, to + 12);
    tables.push(packed < size ? inflateSync(raw) : raw, Buffer.alloc(padding));
    offset += size + padding;
  }
  return new Uint8Array(Buffer.concat([head, ...tables])).buffer;
}

/** Each family is split into files by characters. Finds the one that holds this character. */
function find(family, weight, char) {
  const folder = `node_modules/@fontsource/${family}`, code = char.codePointAt(0);
  if (!families.has(family)) families.set(family, Object.entries(json(`${folder}/unicode.json`)).map(([name, ranges]) => ({
    name: name.replace(/[[\]]/g, ''),
    ranges: ranges.split(',').map(range => range.trim().slice(2).split('-').map(end => parseInt(end, 16))),
  })));
  for (const { name } of families.get(family).filter(part => part.ranges.some(([first, last = first]) => code >= first && code <= last))) {
    const file = `${folder}/files/${family}-${name}-${weight}-normal.woff`;
    if (!fonts.has(file)) {
      const face = new hb.Face(new hb.Blob(unpack(read(file))));
      fonts.set(file, { font: new hb.Font(face), units: face.upem, codes: new Set(face.collectUnicodes()) });
    }
    if (fonts.get(file).codes.has(code)) return fonts.get(file);
  }
}

/** The outline of one line of text at size 1000, and its width at size 1. */
function outline(text, language, weight) {
  const runs = [];
  for (const char of text) {
    const font = (own[language] && find(own[language], weight, char)) ?? find('inter', weight, char);
    if (!font) throw Error(`no font has "${char}" of "${text}"`);
    if (runs.at(-1)?.font === font) runs.at(-1).text += char;
    else runs.push({ font, text: char });
  }
  let width = 0, path = '';
  for (const { font: { font, units }, text } of runs) {
    const buffer = new hb.Buffer();
    buffer.addText(text);
    buffer.guessSegmentProperties();
    hb.shape(font, buffer);
    const places = buffer.getGlyphPositions();
    buffer.getGlyphInfos().forEach(({ codepoint }, i) => {
      const { xOffset, yOffset, xAdvance } = places[i], left = width + xOffset / units, up = yOffset / units;
      path += font.glyphToPath(codepoint).replace(/(-?[\d.]+),(-?[\d.]+)/g, (_, x, y) => `${Math.round((left + x / units) * 1000)} ${Math.round(-(up + y / units) * 1000)}`);
      width += xAdvance / units;
    });
  }
  return { path, width };
}

// Text in a box

/** Splits a text into lines, only where the language allows it. */
function wrap(text, language, fits) {
  let words = text.split(/(?<= )/);
  if (['schinese', 'tchinese', 'japanese', 'thai'].includes(language)) {
    words = [];
    for (const { segment } of new Intl.Segmenter(languages[language].code, { granularity: 'word' }).segment(text)) {
      if (words.length && /^[、。，！？）\s]/.test(segment)) words[words.length - 1] += segment;
      else words.push(segment);
    }
  }
  const lines = [''];
  for (const word of words) {
    if (lines.at(-1) && !fits((lines.at(-1) + word).trimEnd())) lines.push(word);
    else lines[lines.length - 1] += word;
  }
  return lines.map(line => line.trim());
}

/** Writes a text in lines of about the same length. Shrinks it from `size` to `least` until it fits. `y` is the middle of all lines. */
function write(text, language, { x, y, size, least, width, rows = 1, weight, fill, center = false }) {
  const measure = line => outline(line, language, weight).width;
  for (; size >= least; size -= .5) {
    const fitting = limit => {
      const lines = wrap(text, language, line => measure(line) * size <= limit);
      return lines.length <= rows && lines.every(line => measure(line) * size <= width) && lines;
    };
    let lines = fitting(width);
    if (!lines) continue;
    for (let limit = width / 2; limit < width; limit += width / 25) {
      const even = fitting(limit);
      if (even && even.length === lines.length) { lines = even; break; }
    }
    return lines.map((line, i) => {
      const { path, width } = outline(line, language, weight);
      const left = center ? x - width * size / 2 : x, base = y + (i - (lines.length - 1) / 2) * size * 1.18 + size * .36;
      return `<path transform="translate(${round(left)} ${round(base)}) scale(${size / 1000})" fill="${fill}" d="${path}"/>`;
    }).join('');
  }
  throw Error(`"${text}" does not fit into the picture`);
}

// Parts of the picture

const box = (x, y, width, height, fill, more = '') => `<rect x="${round(x)}" y="${round(y)}" width="${round(width)}" height="${round(height)}" fill="${fill}"${more}/>`;
const frame = ` stroke="${color.line}" stroke-width="1.5"`;
/** Stands for a line of text that nobody has to read. */
const bar = (x, y, width, height = 4.5, fill = color.soft) => box(x, y, width, height, fill, ` rx="${height / 2}"`);
const tick = (x, y, size, stroke) => `<path d="M${x} ${y}l${round(size * .35)} ${round(size * .35)} ${round(size * .6)}-${round(size * .7)}" fill="none" stroke="${stroke}" stroke-width="${round(size * .22)}"/>`;
const cross = (x, y) => `<path d="M${x} ${y}l8.5 8.500m0-8.500l-8.5 8.5" stroke="${color.soft}" stroke-width="2"/>`;

const bug = `<g fill="none" stroke="${color.yellow}" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"><path d="M34 46 20 40 14 26M31 60H10M34 75 20 82 14 96M66 46 80 40 86 26M69 60H90M66 75 80 82 86 96M41 22 34 11M59 22 66 11"/></g><path fill="${color.yellow}" d="M35 35a15 15 0 0 1 30 0ZM47.5 39H32Q28 48 28 60C28 78 37 92 47.5 93ZM52.5 39H68Q72 48 72 60C72 78 63 92 52.5 93Z"/>`;
const machine = `<rect x="3" y="5" width="60" height="58" rx="5" fill="#0006"/><rect width="60" height="58" rx="5" fill="#3e5361" stroke="#0d1215" stroke-width="3"/><rect x="7" y="8" width="17" height="42" rx="2" fill="#1b2830"/><g fill="#d08b4d" stroke="#5b3418" stroke-width="1.5"><circle cx="15.5" cy="17" r="5"/><circle cx="15.5" cy="29" r="5"/><circle cx="15.5" cy="41" r="5"/></g><circle cx="42" cy="21" r="12" fill="#b9512f" stroke="#0d1215" stroke-width="3"/><circle cx="42" cy="21" r="6" fill="#0d1215"/><path d="M33 40h18v12H33Z" fill="#e8923c" stroke="#0d1215" stroke-width="2.5"/><path d="M-8 4V-7H4M56-7H68V4M68 54V65H56M4 65H-8V54" fill="none" stroke="#fff" stroke-width="3"/>`;
const cursor = `<path d="M0 0V21L5.5 16 9 24 13 22.3 9.5 14.500H17Z" fill="#fff" stroke="${color.ink}" stroke-width="2" stroke-linejoin="round"/>`;
const info = '<circle cx="12" cy="5" r="3"/><path d="M8 10h6v9h3v3H7v-3h3v-6H8Z"/>';

/** A selected machine and its panel, where the bug sits next to the information button. */
const select = () => `<g transform="translate(64 12) scale(.72)">${machine}</g>`
  + box(8, 66, 176, 69, color.window, frame) + bar(18.5, 77.5, 74, 8, color.white) + [53, 81, 67].map((width, i) => bar(18.5, 95 + 11.5 * i, width, 5)).join('')
  + `<g transform="translate(112 73) scale(.186)">${bug}</g><circle cx="121.5" cy="82.7" r="15.8" fill="none" stroke="${color.yellow}" stroke-width="3"/>`
  + `<g transform="translate(136.5 74) scale(.73)" fill="${color.white}">${info}</g><path d="M158.5 78.500h16l-8 9.500Z" fill="${color.white}"/><g transform="translate(129.5 89.7) scale(.95)">${cursor}</g>`;

/** The window of the report, with the words that the player sees in the game. */
const report = ({ Title, What, Picture, Send }, language) => {
  const text = (words, y, size, width, more) => write(words, language, { x: 21.5, y, size, least: 7.5, width, weight: 500, fill: color.white, ...more });
  return box(10, 7, 172, 126, color.window, frame) + text(Title, 22.5, 13, 134, { weight: 700 }) + cross(163, 16.5) + text(What, 38.5, 10, 149)
    + box(21.5, 48, 149, 31, color.field, frame) + bar(28, 55.5, 122) + bar(28, 66, 101)
    + box(21.5, 85.5, 10.5, 10.5, color.mint) + tick(23.5, 90.7, 6.5, color.ink) + text(Picture, 90.7, 10, 132, { x: 37.5 })
    + box(21.5, 102.5, 149, 20, color.mint) + text(Send, 112.5, 11.5, 138, { x: 96, weight: 700, fill: color.ink, center: true });
};

/** The answer of the author. */
const answer = ({ Reply, State_fixed }, language) => box(10, 20, 172, 100, color.window, frame)
  + write(Reply.replace('{0}', '12'), language, { x: 21.5, y: 35.5, size: 13, least: 9, width: 149, weight: 700, fill: color.white })
  + box(21.5, 49.5, 149, 59, color.field, frame) + `<circle cx="37.5" cy="67.5" r="8.5" fill="${color.mint}"/>` + tick(33.5, 67.5, 9, color.ink)
  + write(State_fixed, language, { x: 53, y: 67.5, size: 11.5, least: 9, width: 111, rows: 2, weight: 500, fill: color.white }) + bar(30, 87.5, 127) + bar(30, 98, 89);

function picture(language) {
  const { game } = languages[language], file = json(`../../Steam/texts/${language}.json`), texts = file.texts ?? file;
  const labels = Object.fromEntries([...read(`../../Mod/Languages/${game ?? 'English'}/Keyed/TellTheModder.xml`).toString().matchAll(/<TellTheModder_(\w+)>(.*?)</g)].map(([, key, value]) => [key, value]));
  const captions = ['select', 'write', 'answer'].map(step => texts[`picture.${step}`]), spoken = game ? language : 'english';
  const steps = [select(), report(labels, spoken), answer(labels, spoken)].map((drawing, i) => {
    const x = 14 + 205 * i;
    return `<svg x="${x}" y="14" width="192" height="140"><rect width="192" height="140" rx="6" fill="${i === 2 ? '#0c2620' : '#5a4b40'}"/>${drawing}</svg>`
      + write(captions[i], language, { x: x + 96, y: 194, size: 19, least: 14, width: 186, rows: 2, weight: 800, fill: color.ink, center: true });
  });
  const arrows = [212.5, 417.5].map(x => `<circle cx="${x}" cy="84" r="15" fill="${color.yellow}" stroke="${color.mint}" stroke-width="3"/><path d="M${x - 7.5} 82.300h7v-4.100l8 5.8-8 5.800v-4.100h-7Z" fill="${color.ink}"/>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1260" height="472" viewBox="0 0 630 236"><clipPath id="a"><rect width="630" height="236" rx="10"/></clipPath><g clip-path="url(#a)"><path fill="${color.mint}" d="M0 0h630v236H0Z"/><circle cx="600" cy="250" r="190" fill="${color.shade}"/></g>${steps.join('')}${arrows.join('')}</svg>\n`;
}

const chosen = process.argv.slice(2), folder = new URL('../../Site/steam/', import.meta.url);
const unknown = chosen.filter(language => !languages[language]);
if (unknown.length) throw Error(`Unknown language: ${unknown.join(', ')}. Known: ${Object.keys(languages).join(', ')}`);
mkdirSync(folder, { recursive: true });
let done = 0;
for (const language of chosen.length ? chosen : Object.keys(languages)) {
  try {
    writeFileSync(new URL(`${language}.svg`, folder), picture(language));
    done++;
  } catch (error) {
    console.error(`${language}: ${error.message}`);
    process.exitCode = 1;
  }
}
console.log(`${done} pictures are in ${fileURLToPath(folder)}`);
