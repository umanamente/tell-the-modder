/**
 * The picture in the description of the Workshop page, in every language of Steam.
 *
 *   npm ci --prefix Tools/pictures
 *   node Tools/pictures/draw.mjs [german]   write Site/steam/<language>.svg
 *
 * The captions are the texts "picture.…" in Steam/texts, the words in the drawn windows come from the mod's own translation.
 * Steam shows pictures at most 630 pixels wide. Text becomes shapes, because an SVG inside <img> cannot load fonts.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { bar, box, bug, color, cross, cursor, frame, info, json, languages, machine, read, tick, write } from './parts.mjs';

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

/** What the author gets: the log with its error, the mod list and a screenshot. */
const parts = () => {
  const sheet = lines => `<path d="M0 0H31L42 11V56H0Z" fill="#fbf7ec" stroke="${color.ink}" stroke-width="2" stroke-linejoin="round"/><path d="M31 0V11H42" fill="none" stroke="${color.ink}" stroke-width="2" stroke-linejoin="round"/>` + lines;
  const log = sheet([17, 26, 35, 44].map((y, i) => bar(7, y, [26, 28, 22, 27][i], 4, i === 1 ? '#c2410c' : color.soft)).join(''));
  const list = sheet([16, 27, 38].map((y, i) => box(6, y, 7, 7, color.mint, ` stroke="${color.ink}" stroke-width="1"`) + bar(17, y + 1.5, [19, 15, 18][i], 4)).join(''));
  const photo = box(0, 0, 56, 44, '#fbf7ec', ` rx="3" stroke="${color.ink}" stroke-width="2"`) + box(5, 5, 46, 30, '#6d7650') + `<g transform="translate(17.500 8.500) scale(.37)">${machine}</g>`;
  const place = (x, y, drawing) => `<g transform="translate(${x} ${y})">${drawing}</g>`;
  return place(18, 20, log) + place(68, 20, list) + place(118, 26, photo)
    + box(10, 88, 172, 40, color.window, frame) + `<circle cx="32" cy="108" r="11" fill="${color.mint}"/>` + tick(26.500, 108, 11.500, color.ink) + bar(52, 97, 78, 7, color.white) + bar(52, 111, 112, 5);
};

function picture(language) {
  const { game } = languages[language], file = json(`../../Steam/texts/${language}.json`), texts = file.texts ?? file;
  const labels = Object.fromEntries([...read(`../../Mod/Languages/${game ?? 'English'}/Keyed/TellTheModder.xml`).toString().matchAll(/<TellTheModder_(\w+)>(.*?)</g)].map(([, key, value]) => [key, value]));
  const captions = ['select', 'write', 'author'].map(step => texts[`picture.${step}`]), spoken = game ? language : 'english';
  const steps = [select(), report(labels, spoken), parts()].map((drawing, i) => {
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
