import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import pngToIco from 'png-to-ico';

const outDir = path.resolve('build');
fs.mkdirSync(outDir, { recursive: true });

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#EE8058"/>
      <stop offset="1" stop-color="#C94A27"/>
    </linearGradient>
    <filter id="shadow" x="-20%" y="-20%" width="140%" height="140%">
      <feDropShadow dx="0" dy="14" stdDeviation="16" flood-color="#5A1F0E" flood-opacity="0.28"/>
    </filter>
  </defs>
  <rect width="512" height="512" rx="116" fill="#153A30"/>
  <rect x="26" y="26" width="460" height="460" rx="98" fill="url(#bg)"/>
  <rect x="27" y="27" width="458" height="458" rx="97" fill="none" stroke="rgba(255,255,255,0.16)" stroke-width="2"/>
  <g filter="url(#shadow)">
    <path d="M146 140h190c39 0 70 31 70 70v62c0 39-31 70-70 70h-66l-78 60v-60h-46c-39 0-70-31-70-70v-62c0-39 31-70 70-70Z" fill="#FFF8EE"/>
  </g>
  <circle cx="191" cy="245" r="19" fill="#D95731"/>
  <circle cx="256" cy="245" r="19" fill="#D95731"/>
  <circle cx="321" cy="245" r="19" fill="#D95731"/>
</svg>`;

const svgBuffer = Buffer.from(svg);
fs.writeFileSync(path.join(outDir, 'icon.svg'), svgBuffer);
await sharp(svgBuffer).png().toFile(path.join(outDir, 'icon.png'));

const sizes = [256, 128, 64, 48, 32, 16];
const pngPaths = [];
for (const size of sizes) {
  const file = path.join(outDir, `icon-${size}.png`);
  await sharp(svgBuffer).resize(size, size).png().toFile(file);
  pngPaths.push(file);
}
const ico = await pngToIco(pngPaths);
fs.writeFileSync(path.join(outDir, 'icon.ico'), ico);
for (const file of pngPaths) fs.unlinkSync(file);
console.log('Generated build/icon.png and build/icon.ico');
