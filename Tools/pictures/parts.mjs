/** What all pictures share: colours, text as shapes in every language, and the drawings from the game. */
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import * as hb from 'harfbuzzjs';

export const read = file => readFileSync(new URL(file, import.meta.url));
export const json = file => JSON.parse(read(file));
export const languages = json('../../Steam/languages.json');
export const color = { mint: '#84dfca', shade: '#6fd0ba', ink: '#12171c', window: '#15191d', field: '#22282d', line: '#4b5a62', yellow: '#f3c765', white: '#f2f6f5', soft: '#7d8b91' };
export const round = value => +value.toFixed(2);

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
export function write(text, language, { x, y, size, least, width, rows = 1, weight, fill, center = false }) {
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

export const box = (x, y, width, height, fill, more = '') => `<rect x="${round(x)}" y="${round(y)}" width="${round(width)}" height="${round(height)}" fill="${fill}"${more}/>`;
export const frame = ` stroke="${color.line}" stroke-width="1.5"`;
/** Stands for a line of text that nobody has to read. */
export const bar = (x, y, width, height = 4.5, fill = color.soft) => box(x, y, width, height, fill, ` rx="${height / 2}"`);
export const tick = (x, y, size, stroke) => `<path d="M${x} ${y}l${round(size * .35)} ${round(size * .35)} ${round(size * .6)}-${round(size * .7)}" fill="none" stroke="${stroke}" stroke-width="${round(size * .22)}"/>`;
export const cross = (x, y) => `<path d="M${x} ${y}l8.5 8.500m0-8.500l-8.5 8.5" stroke="${color.soft}" stroke-width="2"/>`;

export const bug = `<g fill="none" stroke="${color.yellow}" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"><path d="M34 46 20 40 14 26M31 60H10M34 75 20 82 14 96M66 46 80 40 86 26M69 60H90M66 75 80 82 86 96M41 22 34 11M59 22 66 11"/></g><path fill="${color.yellow}" d="M35 35a15 15 0 0 1 30 0ZM47.5 39H32Q28 48 28 60C28 78 37 92 47.5 93ZM52.5 39H68Q72 48 72 60C72 78 63 92 52.5 93Z"/>`;
export const machine = `<rect x="3" y="5" width="60" height="58" rx="5" fill="#0006"/><rect width="60" height="58" rx="5" fill="#3e5361" stroke="#0d1215" stroke-width="3"/><rect x="7" y="8" width="17" height="42" rx="2" fill="#1b2830"/><g fill="#d08b4d" stroke="#5b3418" stroke-width="1.5"><circle cx="15.5" cy="17" r="5"/><circle cx="15.5" cy="29" r="5"/><circle cx="15.5" cy="41" r="5"/></g><circle cx="42" cy="21" r="12" fill="#b9512f" stroke="#0d1215" stroke-width="3"/><circle cx="42" cy="21" r="6" fill="#0d1215"/><path d="M33 40h18v12H33Z" fill="#e8923c" stroke="#0d1215" stroke-width="2.5"/><path d="M-8 4V-7H4M56-7H68V4M68 54V65H56M4 65H-8V54" fill="none" stroke="#fff" stroke-width="3"/>`;
export const cursor = `<path d="M0 0V21L5.5 16 9 24 13 22.3 9.5 14.500H17Z" fill="#fff" stroke="${color.ink}" stroke-width="2" stroke-linejoin="round"/>`;
export const info = '<circle cx="12" cy="5" r="3"/><path d="M8 10h6v9h3v3H7v-3h3v-6H8Z"/>';
