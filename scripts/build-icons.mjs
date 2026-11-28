// Renders app icons from KanjiVG stroke data for 字 (no font dependency).
import fs from 'node:fs';
import sharp from 'sharp';

const svgSrc = await (await fetch('https://cdn.jsdelivr.net/gh/KanjiVG/kanjivg@r20240807/kanji/05b57.svg')).text();
const paths = [...svgSrc.matchAll(/<path[^>]*\sd="([^"]+)"/g)].map((m) => m[1]);

const icon = (pad) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <rect width="512" height="512" fill="#B8352A"/>
  <g transform="translate(${pad} ${pad}) scale(${(512 - pad * 2) / 109})" fill="none" stroke="#F6F1E7"
     stroke-width="7" stroke-linecap="round" stroke-linejoin="round">
    ${paths.map((d) => `<path d="${d}"/>`).join('\n    ')}
  </g>
</svg>`;

fs.writeFileSync('public/icons/icon.svg', icon(64));
fs.writeFileSync('assets/icon.svg', icon(64));
for (const [name, size, pad] of [
  ['icon-192.png', 192, 64],
  ['icon-512.png', 512, 64],
  ['maskable-512.png', 512, 110],
  ['apple-touch-icon.png', 180, 64],
]) {
  await sharp(Buffer.from(icon(pad))).resize(size, size).png().toFile(`public/icons/${name}`);
}
console.log('icons written');
