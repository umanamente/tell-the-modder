/**
 * The way of a report from the player to the author and back, for the home page and the guides.
 *
 *   npm ci --prefix Tools/pictures
 *   node Tools/pictures/journey.mjs [german]   write Site/journey/<language>.svg
 *
 * The texts are "journey.…" in Steam/texts, the words in the drawn windows come from the mod's own translation.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { siCloudflare, siDiscord, siDocker, siDropbox, siGithub, siGoogledrive, siNodedotjs, siSteam, siTelegram } from 'simple-icons';
import { bar, bug, color, cursor, info, json, languages, machine, read, tick, write } from './parts.mjs';

const width = 1000, height = 1180;
const { ink, mint, yellow, white, window: dark, line } = color;
const paper = '#fbf7ec', card = '#ffffff', soft = '#46525a', back = '#c2410c', pale = '#d9f5ee', skin = '#e8b58e';

const at = (x, y, drawing, scale = 1) => `<g transform="translate(${x} ${y})${scale === 1 ? '' : ` scale(${scale})`}">${drawing}</g>`;
const rect = (x, y, w, h, fill, r = 0, more = '') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}"${r ? ` rx="${r}"` : ''}${more}/>`;
const edge = (stroke = ink, size = 2.5) => ` stroke="${stroke}" stroke-width="${size}" stroke-linejoin="round"`;
const path = (d, stroke = ink, size = 2.5, fill = 'none') => `<path d="${d}" fill="${fill}" stroke="${stroke}" stroke-width="${size}" stroke-linecap="round" stroke-linejoin="round"/>`;

// People, as simple as the ones in the game: no arms, a round head.

const person = (shirt, hair) => path('M-30 62C-32 24-20 8 0 8S32 24 30 62Z', ink, 3, shirt)
  + `<circle cy="-14" r="24" fill="${skin}"${edge(ink, 3)}/>` + path(hair, ink, 3, '#5b3a22')
  + `<circle cx="-8" cy="-11" r="2.6" fill="${ink}"/><circle cx="8" cy="-11" r="2.6" fill="${ink}"/>`;
const player = person('#6a86b8', 'M-25-14C-30-42-8-46 2-42 22-44 28-26 24-14 18-28 4-30-6-26-14-30-22-24-25-14Z');
const author = person(mint, 'M-25-10C-32-44-6-46 0-40 14-46 32-34 25-10 22-22 14-30 0-28-12-30-22-22-25-10Z')
  + `<g fill="none"${edge(ink, 2.2)}><circle cx="-8.500" cy="-11" r="6.500"/><circle cx="8.500" cy="-11" r="6.500"/><path d="M-2-11h4"/></g>`;

const smoke = `<g fill="#3a3f43" opacity=".75"><circle cx="0" cy="0" r="12"/><circle cx="12" cy="-16" r="15"/><circle cx="-4" cy="-32" r="17"/></g>`
  + path('M-22 6l-9 6M-16-12l-12-3M26 10l10 4', yellow, 4);

/** A piece of the colony: ground, a belt, the broken machine and the player. */
const colony = () => {
  const tufts = [[34, 30], [150, 22], [404, 34], [392, 160], [26, 180], [238, 206], [300, 24]].map(([x, y]) => path(`M${x} ${y}l-4-9M${x} ${y}v-11M${x} ${y}l5-8`, '#7d8f4a', 2.5)).join('');
  const belt = rect(28, 92, 176, 34, '#5b666c', 4, edge(ink, 2.5)) + [48, 84, 120, 156].map(x => path(`M${x} 101l9 8-9 8`, '#aab4b8', 3)).join('')
    + [[62, '#c98a4b'], [134, '#9aa7ad']].map(([x, fill]) => rect(x, 97, 24, 23, fill, 4, edge(ink, 2))).join('');
  return tufts + belt + at(204, 68, machine, 1.35) + at(268, 60, smoke) + at(62, 196, player, .82);
};

/** The bug and its neighbours below a selected machine. */
const panel = () => rect(0, 0, 218, 78, dark, 6, edge(line, 2)) + bar(14, 13, 84, 9, white) + [66, 92, 74].map((w, i) => bar(14, 33 + 13 * i, w, 6)).join('')
  + `<circle cx="150" cy="38" r="25" fill="none" stroke="${yellow}" stroke-width="4"/>` + at(131, 19, bug, .38)
  + at(184, 26, `<g fill="${white}">${info}</g>`, .95) + at(158, 49, cursor, 1.35);

// What lies in the parcel

const sheet = (inside, more = '') => `<path d="M0 0H50L68 18V88H0Z" fill="${paper}"${edge()}${more}/><path d="M50 0V18H68" fill="none"${edge()}/>` + inside;
const log = sheet([26, 38, 62, 74].map((y, i) => bar(10, y, [44, 34, 46, 28][i], 5, '#8b979c')).join('') + bar(10, 50, 40, 5, back));
const list = sheet([28, 44, 60, 76].map((y, i) => rect(10, y - 5, 9, 9, mint, 2, edge(ink, 1.5)) + bar(25, y - 3, [32, 26, 34, 22][i], 5, '#8b979c')).join(''));
const photo = rect(0, 0, 96, 74, paper, 5, edge()) + rect(8, 8, 80, 50, '#6d7650', 2, edge(ink, 1.5)) + at(28, 14, machine, .62);
const disk = `<path d="M0 6Q0 0 6 0H54L66 12V60Q66 66 60 66H6Q0 66 0 60Z" fill="#6a86b8"${edge()} stroke-dasharray="7 5"/>` + rect(16, 0, 32, 22, paper, 0, edge(ink, 2)) + rect(12, 36, 42, 30, paper, 0, edge(ink, 2));

const parcel = (label = '') => path('M0 30 24 0H196L220 30V122H0Z', ink, 3, '#d9a566') + path('M0 30H220', ink, 3) + path('M0 30 24 0H196L220 30Z', ink, 3, '#b98345')
  + label;
const sticker = rect(80, 48, 60, 60, white, 6, edge(ink, 2.5)) + at(87, 54, bug.replaceAll(yellow, ink), .46);

// The two roads

/** The sign of a service in its own colour. The signs belong to their owners and only name the services. */
const sign = ({ hex, path }, x, y, size) => at(x, y, `<path fill="#${hex}" d="${path}"/>`, +(size / 24).toFixed(3));

const mailbox = path('M42 58V96', ink, 5) + path('M0 58V22Q0 0 21 0H63Q84 0 84 22V58Z', ink, 3, yellow) + path('M42 58V22Q42 0 21 0', ink, 3) + rect(8, 24, 26, 7, ink, 3) + path('M84 34V4H102V16H84', ink, 3, back);

/** A page in the browser with the report already in it. */
const browser = () => rect(0, 0, 290, 138, card, 8, edge()) + path('M0 8Q0 0 8 0H282Q290 0 290 8V24H0Z', ink, 2.5, '#dfe6e6')
  + ['#e06c55', yellow, mint].map((fill, i) => `<circle cx="${15 + 15 * i}" cy="12" r="4" fill="${fill}"/>`).join('') + rect(66, 6, 208, 12, card, 6)
  + bar(16, 38, 130, 10, ink) + rect(16, 58, 258, 44, '#f4f7f7', 4, edge('#a9b7b8', 1.5)) + [236, 210].map((w, i) => bar(26, 69 + 14 * i, w, 6, '#8b979c')).join('')
  + rect(194, 110, 80, 20, '#2f8f5b', 5) + bar(212, 117, 44, 6, white) + at(248, 118, cursor, 1.3);

const rack = [0, 1, 2].map(i => rect(0, 34 * i, 128, 30, dark, 5, edge(ink, 2.5)) + [0, 1, 2].map(j => bar(12 + 20 * j, 34 * i + 12, 14, 6)).join('')
  + `<circle cx="100" cy="${34 * i + 15}" r="4.500" fill="${mint}"/><circle cx="114" cy="${34 * i + 15}" r="4.500" fill="${i === 1 ? yellow : mint}"/>`).join('');

const channels = {
  GitHub: sign(siGithub, 5, 5, 34), Telegram: sign(siTelegram, 5, 5, 34), Discord: sign(siDiscord, 5, 5, 34),
  mail: rect(7, 11, 30, 22, 'none', 3, edge(ink, 2.8)) + path('M8 13 22 24 36 13', ink, 2.8),
  webhook: path('M17 11C10 12 13 21 8 22 13 23 10 32 17 33M27 11C34 12 31 21 36 22 31 23 34 32 27 33', ink, 2.8),
};

/** The author reads the report and mends the mod. */
const desk = () => rect(0, 128, 330, 14, '#8a5a34', 4, edge(ink, 3)) + path('M24 142V168M306 142V168', ink, 6)
  + at(76, 66, author) + rect(140, 12, 150, 96, dark, 7, edge(ink, 3)) + path('M204 108 198 128H232L226 108', ink, 3, '#5b666c')
  + bar(154, 27, 70, 8, white) + bar(154, 44, 112, 6) + bar(154, 57, 96, 6, '#ef8b6a') + bar(154, 70, 118, 6) + bar(154, 83, 60, 6)
  + at(250, 74, `<path d="M0 0 34 34" stroke="${ink}" stroke-width="17" stroke-linecap="round"/><path d="M0 0 34 34" stroke="${yellow}" stroke-width="10" stroke-linecap="round"/><path d="M-14-14A17 17 0 1 0 12-10L2-2-6-8Z" fill="${yellow}"${edge(ink, 3)}/>`);

function picture(language) {
  const { game } = languages[language], file = json(`../../Steam/texts/${language}.json`), texts = file.texts ?? file, spoken = game ? language : 'english';
  const label = key => new RegExp(`<TellTheModder_${key}>(.*?)<`).exec(read(`../../Mod/Languages/${game ?? 'English'}/Keyed/TellTheModder.xml`))[1];
  const say = (key, x, y, size, limit, more = {}) => write(texts[`journey.${key}`] ?? key, more.language ?? language, { x, y, size, least: size * .7, width: limit, weight: 500, fill: ink, ...more });
  const spokenLabel = (text, x, y, size, limit, more = {}) => write(text, spoken, { x, y, size, least: size * .65, width: limit, weight: 500, fill: white, ...more });
  const plate = (x, y, w, h, fill = card) => rect(x, y, w, h, fill, 18, edge(ink, 3));
  const step = (number, key, x, y, limit) => `<circle cx="${x + 19}" cy="${y}" r="19" fill="${yellow}"${edge(ink, 3)}/>` + write(String(number), 'english', { x: x + 19, y, size: 21, least: 21, width: 30, weight: 800, fill: ink, center: true })
    + say(key, x + 50, y, 21, limit - 50, { weight: 800, rows: 2 });
  const arrow = (d, stroke = ink) => `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="6" stroke-linejoin="round" marker-end="url(#${stroke === ink ? 'to' : 'back'})"/>`;
  const head = (id, fill) => `<marker id="${id}" viewBox="0 0 10 10" refX="6" refY="5" markerWidth="4" markerHeight="4" orient="auto"><path d="M0 0 10 5 0 10Z" fill="${fill}"/></marker>`;
  const host = (name, icon, x) => rect(x, 584, 74, 66, pale, 10, edge(ink, 2)) + sign(icon, x + 21, 589, 32)
    + write(name, 'english', { x: x + 37, y: 635, size: 12, least: 9, width: 68, weight: 700, fill: ink, center: true });
  const item = (drawing, key, x, y, middle, more) => at(x, y, drawing) + say(key, middle, 208, 14.5, 98, { center: true, rows: 2, weight: 700, ...more });

  const play = plate(30, 30, 450, 330, '#8d9465') + `<g clip-path="url(#ground)">${at(30, 30, colony())}</g>` + at(252, 178, panel())
    + `<path d="M30 278H480V342Q480 360 462 360H48Q30 360 30 342Z" fill="${card}"${edge(ink, 3)}/>` + step(1, 'click', 46, 319, 420);
  const pack = plate(520, 30, 450, 330)
    + item(log, 'log', 546, 96, 580) + item(list, 'mods', 650, 96, 684) + item(photo, 'screenshot', 748, 104, 796) + item(disk, 'save', 879, 110, 912, { fill: soft })
    + step(2, 'pack', 536, 63, 420) + rect(536, 240, 418, 104, pale, 12) + at(552, 252, parcel(sticker), .66) + say('private', 712, 292, 15, 228, { rows: 4 });
  const any = plate(30, 440, 370, 380) + step(3, 'any', 46, 474, 340) + at(70, 510, browser())
    + sign(siGithub, 48, 666, 26) + sign(siSteam, 48, 700, 26) + say('page', 90, 696, 16, 300, { rows: 3, weight: 700 })
    + sign(siGoogledrive, 48, 742, 26) + sign(siDropbox, 48, 776, 26) + say('storage', 90, 772, 14.5, 296, { rows: 3, fill: soft });
  const own = plate(440, 440, 530, 380, mint) + step(3, 'server', 456, 474, 500) + at(462, 520, rack)
    + at(610, 528, mailbox, .92) + say('button', 726, 532, 16, 230, { rows: 2, weight: 700 }) + say('runs', 726, 567, 14, 230, { rows: 1 })
    + host('Cloudflare', siCloudflare, 726) + host('Docker', siDocker, 804) + host('Node.js', siNodedotjs, 882)
    + say('channels', 462, 679, 16, 490, { rows: 1, weight: 700 })
    + Object.entries(channels).map(([name, drawing], i) => rect(462 + 100 * i, 702, 88, 96, card, 12, edge(ink, 2.5)) + at(484 + 100 * i, 711, drawing)
      + (texts[`journey.${name}`] ? say(name, 506 + 100 * i, 779, 14, 80, { center: true, weight: 700 }) : write(name === 'webhook' ? 'Webhook' : name, 'english', { x: 506 + 100 * i, y: 779, size: 14, least: 10, width: 80, weight: 700, fill: ink, center: true }))).join('');
  const mend = plate(30, 900, 450, 250) + at(90, 912, desk()) + step(4, 'mend', 46, 1113, 420);
  const reply = plate(520, 900, 450, 250, dark) + rect(560, 922, 370, 128, color.field, 8, edge(line, 2))
    + spokenLabel(label('Reply').replace('{0}', '12'), 580, 946, 18, 330, { weight: 800 })
    + `<circle cx="598" cy="995" r="18" fill="${mint}"/>` + tick(589, 995, 19, ink) + spokenLabel(label('State_fixedIn').replace('{0}', '1.3'), 630, 995, 17, 284, { rows: 3 }) + [300].map(w => bar(580, 1029, w, 6)).join('')
    + `<path d="M520 1072H970V1132Q970 1150 952 1150H538Q520 1150 520 1132Z" fill="${card}"${edge(ink, 3)}/>` + step(5, 'answer', 536, 1111, 420);

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><defs>${head('to', ink)}${head('back', back)}<clipPath id="ground"><path d="M30 278V48Q30 30 48 30H462Q480 30 480 48V278Z"/></clipPath></defs>`
    + `<path fill="${mint}" d="M0 0H${width}V${height}H0Z"/><circle cx="880" cy="1170" r="420" fill="${color.shade}"/><circle cx="60" cy="380" r="200" fill="${color.shade}"/>`
    + play + pack + any + own + mend + reply
    + arrow('M481 150H508') + arrow('M640 361V400H215V428') + arrow('M745 361V428') + arrow('M215 821V888') + arrow('M462 821V888') + arrow('M481 990H508', back)
    + `<circle cx="420" cy="625" r="25" fill="${yellow}"${edge(ink, 3)}/>` + say('or', 420, 625, 16, 42, { center: true, weight: 800, least: 8 })
    + `</svg>\n`;
}

const chosen = process.argv.slice(2), folder = new URL('../../Site/journey/', import.meta.url);
mkdirSync(folder, { recursive: true });
for (const language of chosen.length ? chosen : Object.keys(languages)) {
  try { writeFileSync(new URL(`${language}.svg`, folder), picture(language)); } catch (error) {
    console.error(`${language}: ${error.message}`);
    process.exitCode = 1;
  }
}
console.log(`The pictures are in ${fileURLToPath(folder)}`);
