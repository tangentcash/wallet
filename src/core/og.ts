import { initWasm, Resvg } from '@resvg/resvg-wasm';
import { readFileSync } from 'node:fs';
const loadAsset = (relative: string): Buffer => readFileSync(new URL(relative, import.meta.url));
const ogWasmBytes = (): Buffer => loadAsset('./assets/resvg-index-bg.wasm');
const fontBuffers: Uint8Array[] = [loadAsset('./assets/Inter-Regular.ttf'), loadAsset('./assets/Inter-SemiBold.ttf'), loadAsset('./assets/Inter-Bold.ttf')];
let wasmInitialization: Promise<void> | null = null;
const faviconSvg = loadAsset('../favicon.svg').toString('utf8');
const faviconInner = faviconSvg.slice(faviconSvg.indexOf('>') + 1, faviconSvg.lastIndexOf('</svg>'));
export type OgSubject = {
  title: string;
  description: string;
  path: string;
  titleAccent?: string;
  stats?: { label: string; value: string; delta?: string; labelAccent?: boolean }[];
};
const escapeXml = (value: string): string => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const charWidth = (character: string, size: number): number => {
  if (character == ' ')
    return size * 0.28;
  if ('ijltfrI.,;:\'"!|()[]{}/-'.includes(character))
    return size * 0.32;
  if ('mwMW@—'.includes(character))
    return size * 0.85;
  if ('ABCDEFGHIJKLMNOPQRSTUVWXYZ'.includes(character))
    return size * 0.70;
  if ('0123456789'.includes(character))
    return size * 0.62;

  return size * 0.55;
};
const textWidth = (value: string, size: number): number => {
  let width = 0;
  for (const character of value)
    width += charWidth(character, size);

  return width;
};
const truncate = (value: string, size: number, maxWidth: number): string => {
  let result = '';
  for (const character of value) {
    if (textWidth(result + character, size) > maxWidth)
      break;

    result += character;
  }

  return result.trimEnd();
};
function wrapText(value: string, size: number, maxWidth: number, maxLines: number): string[] {
  if (maxLines <= 0)
    return [];

  const words: string[] = [];
  for (const word of value.split(/\s+/)) {
    if (word.length == 0)
      continue;

    if (textWidth(word, size) <= maxWidth) {
      words.push(word);
      continue;
    }

    let chunk = '';
    for (const character of word) {
      if (textWidth(chunk + character, size) > maxWidth) {
        words.push(chunk);
        chunk = character;
      } else
        chunk += character;
    }

    if (chunk.length > 0)
      words.push(chunk);
  }

  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const candidate = line.length > 0 ? line + ' ' + word : word;
    if (textWidth(candidate, size) <= maxWidth) {
      line = candidate;
      continue;
    }

    if (line.length > 0)
      lines.push(line);

    line = word;
  }

  if (line.length > 0)
    lines.push(line);

  if (lines.length <= maxLines)
    return lines;

  const kept = lines.slice(0, maxLines);
  kept[maxLines - 1] = truncate(kept[maxLines - 1], size, maxWidth - textWidth('…', size)) + '…';
  return kept;
}
const categoryOf = (path: string): string => {
  const segment = path.replace(/^\/+/, '').split(/[/?#]/)[0] ?? '';
  if (segment.length == 0)
    return 'Home';

  return segment.charAt(0).toUpperCase() + segment.slice(1);
};
function buildSvg(subject: OgSubject): string {
  const stats = (subject.stats ?? []).filter((stat) => stat.value.length > 0).slice(0, 3);
  const category = categoryOf(subject.path);
  const titleLines = wrapText(subject.title, 54, 1072, stats.length > 0 ? 2 : 3);
  const descriptionLines = wrapText(subject.description, 27, 1072, stats.length > 0 ? 0 : 2);
  const descriptionBase = 252 + (titleLines.length - 1) * 70 + 58;
  const chipWidth = Math.min(textWidth(category, 25) + 56, 860);
  const statsElements: string[] = [];
  if (stats.length > 0) {
    const statsBase = 252 + (titleLines.length - 1) * 70 + 96;
    stats.forEach((stat, row) => {
      const baseline = statsBase + row * 54;
      if (stat.label.length == 0) {
        const value = truncate(stat.value, 68, 900);
        const valueWidth = textWidth(value, 68);
        statsElements.push(`<text x="64" y="${baseline + 14}" font-family="Inter" font-weight="700" font-size="68" fill="#F5F7F6">${escapeXml(value)}</text>`);
        if (stat.delta != null && stat.delta.length > 0) {
          const down = stat.delta.startsWith('-');
          statsElements.push(`<text x="${(64 + valueWidth + 32).toFixed(1)}" y="${baseline + 14}" font-family="Inter" font-weight="600" font-size="68" fill="${down ? '#FF6B6B' : '#B0F406'}">${escapeXml(stat.delta)}</text>`);
        }
      } else {
        const accent = stat.labelAccent === true;
        const labelSize = accent ? 40 : 24;
        const label = truncate(stat.label, labelSize, 360);
        const labelWidth = textWidth(label, labelSize);
        const value = truncate(stat.value, 40, 800);
        statsElements.push(`<text x="64" y="${baseline}" font-family="Inter" font-weight="${accent ? '600' : '400'}" font-size="${labelSize}" fill="${accent ? '#B0F406' : '#9BA09A'}">${escapeXml(label)}</text>`);
        statsElements.push(`<text x="${(64 + labelWidth + 26).toFixed(1)}" y="${baseline}" font-family="Inter" font-weight="600" font-size="40" fill="#F5F7F6">${escapeXml(value)}</text>`);
      }
    });
  }

  const titleElements = titleLines.map((line, index) => {
    const baseline = 252 + index * 70;
    const accent = index == 0 && subject.titleAccent != null && subject.titleAccent.length > 0 && line.startsWith(subject.titleAccent) ? subject.titleAccent : null;
    if (accent == null)
      return `<text x="64" y="${baseline}" font-family="Inter" font-weight="600" font-size="54" fill="#F5F7F6">${escapeXml(line)}</text>`;

    const rest = line.slice(accent.length).trimStart();
    const restX = (64 + textWidth(accent, 54) + 44).toFixed(1);
    return `<text x="64" y="${baseline}" font-family="Inter" font-weight="600" font-size="54" fill="#B0F406">${escapeXml(accent)}</text>` +
      (rest.length > 0 ? `<text x="${restX}" y="${baseline}" font-family="Inter" font-weight="600" font-size="54" fill="#F5F7F6">${escapeXml(rest)}</text>` : '');
  }).join('');

  return [
    '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">',
    '<defs>',
    '<pattern id="dots" width="34" height="34" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1.4" fill="#F2F4F3" fill-opacity="0.05"/></pattern>',
    '<linearGradient id="rule" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#B0F406"/><stop offset="1" stop-color="#B0F406" stop-opacity="0"/></linearGradient>',
    '</defs>',
    '<rect width="1200" height="630" fill="#0B0D0C"/>',
    '<rect width="1200" height="630" fill="url(#dots)"/>',
    `<svg x="64" y="44" width="80" height="80" viewBox="0 0 640 640">${faviconInner}</svg>`,
    '<text x="164" y="101" font-family="Inter" font-weight="700" font-size="44" fill="#F2F4F3">Tangent Cash</text>',
    '<text x="1136" y="98" text-anchor="end" font-family="Inter" font-weight="400" font-size="26" fill="#71766F">tangent.cash</text>',
    '<rect x="64" y="152" width="1072" height="5" fill="url(#rule)"/>',
    titleElements,
    descriptionLines.map((line, index) => `<text x="64" y="${descriptionBase + index * 38}" font-family="Inter" font-weight="400" font-size="27" fill="#9BA09A">${escapeXml(line)}</text>`).join(''),
    ...statsElements,
    `<rect x="64" y="540" height="54" rx="27" width="${chipWidth.toFixed(1)}" fill="#F2F4F3" fill-opacity="0.07"/>`,
    `<text x="92" y="576" font-family="Inter" font-weight="400" font-size="25" fill="#B0F406">${escapeXml(category)}</text>`,
    '<text x="1136" y="576" text-anchor="end" font-family="Inter" font-weight="400" font-size="24" fill="#71766F">Non-custodial · Cross-chain · No accounts</text>',
    '</svg>'
  ].join('');
}
export async function renderOgImage(subject: OgSubject): Promise<Uint8Array> {
  if (wasmInitialization == null)
    wasmInitialization = initWasm(new Uint8Array(ogWasmBytes()));

  await wasmInitialization;
  return new Resvg(buildSvg(subject), {
    fitTo: { mode: 'width', value: 1200 },
    font: { loadSystemFonts: false, fontBuffers, defaultFontFamily: 'Inter' }
  }).render().asPng();
}
