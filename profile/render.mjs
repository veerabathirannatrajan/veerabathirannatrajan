import fs from 'fs';
import path from 'path';
import sharp from 'sharp';
import * as simpleIcons from 'simple-icons';
import subsetFontPkg from 'subset-font';
const { subsetFont } = subsetFontPkg;

const CONFIG_PATH = path.resolve('profile/config.json');
const DATA_PATH = path.resolve('profile/data/github.json');
const CARDS_DIR = path.resolve('profile/cards');
const README_PATH = path.resolve('README.md');
const FONT_PATH = path.resolve('node_modules/@fontsource-variable/jetbrains-mono/files/jetbrains-mono-latin-wght-normal.woff2');
const PROFILE_IMG_PATH = path.resolve('profile/profile.png');

const config = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf-8'));
const { colors, cardWidths, animation } = config;

let githubData = null;
if (fs.existsSync(DATA_PATH)) {
  githubData = JSON.parse(fs.readFileSync(DATA_PATH, 'utf-8'));
}

let photoPixelData = null;
async function loadPhotoPixels() {
  if (photoPixelData) return photoPixelData;
  try {
    const img = await sharp(PROFILE_IMG_PATH)
      .resize(40, 40, { fit: 'cover', position: 'center' })
      .grayscale()
      .normalize()
      .raw()
      .toBuffer({ resolveWithObject: true });
    photoPixelData = img.data;
    return photoPixelData;
  } catch (e) {
    console.warn('Could not load profile image, using fallback:', e.message);
    return null;
  }
}

const WIDTH_FULL = cardWidths.full;
const WIDTH_HALF = cardWidths.half;
const SQUARE_SIZE = 10;
const GAP = 2;
const CELL = SQUARE_SIZE + GAP;
const FONT_SIZE = 14;
const FONT_FAMILY = 'JetBrains Mono';

const lightColors = colors.light;
const darkColors = colors.dark;

function getColors(mode) {
  return mode === 'light' ? lightColors : darkColors;
}

function esc(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function hashString(str, max) {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = ((hash << 5) - hash) + str.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash) % max;
}

function getSimpleIcon(slug) {
  const key = 'si' + slug
    .split(/[-.+]/)
    .map(s => s.charAt(0).toUpperCase() + s.slice(1))
    .join('');
  return simpleIcons[key];
}

function shortHash(str, len = 7) {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = ((hash << 5) - hash) + str.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash).toString(16).padStart(len, '0').slice(0, len);
}

function getSquareColor(value, maxValue, squares, isEmpty = false) {
  if (isEmpty || value === 0) return squares[0];
  const ratio = Math.min(value / maxValue, 1);
  const idx = Math.min(Math.floor(ratio * (squares.length - 1)), squares.length - 1);
  return squares[idx];
}

let fontCache = null;
async function loadFontSubset(text) {
  if (fontCache) return fontCache;
  try {
    const fontBuffer = fs.readFileSync(FONT_PATH);
    fontCache = `data:font/woff2;base64,${fontBuffer.toString('base64')}`;
    return fontCache;
  } catch {
    return null;
  }
}

function buildAnimationCSS(duration, delay, keyframesName, mode) {
  const reducedMotion = `@media (prefers-reduced-motion: reduce) {
    .anim { animation: none !important; opacity: 1 !important; transform: none !important; }
  }`;
  return `<style><![CDATA[
    ${reducedMotion}
    @keyframes ${keyframesName} {
      0% { opacity: 0; transform: scale(0.5); }
      100% { opacity: 1; transform: scale(1); }
    }
    .anim { animation: ${keyframesName} ${duration}ms cubic-bezier(0.4, 0, 0.2, 1) ${delay}ms both; }
  ]]></style>`;
}

function rippleAnimation(squareCount, baseDelay = 50, stagger = 30, duration = 400) {
  let css = '';
  for (let i = 0; i < squareCount; i++) {
    const delay = baseDelay + i * stagger;
    css += `.sq-${i} { animation: ripple-in ${duration}ms cubic-bezier(0.4, 0, 0.2, 1) ${delay}ms both; }`;
  }
  css += `
    @keyframes ripple-in {
      0% { opacity: 0; transform: scale(0.3) translateY(10px); }
      60% { transform: scale(1.1); }
      100% { opacity: 1; transform: scale(1) translateY(0); }
    }
    @media (prefers-reduced-motion: reduce) {
      .sq { animation: none !important; opacity: 1 !important; transform: none !important; }
    }
  `;
  return `<style><![CDATA[${css}]]></style>`;
}

function cycleAnimation(buildMs, holdMs, totalMs, className = 'cycle') {
  const clearStart = buildMs + holdMs;
  return `<style><![CDATA[
    @keyframes ${className}-build {
      0% { opacity: 0; transform: scale(0.5); }
      100% { opacity: 1; transform: scale(1); }
    }
    @keyframes ${className}-hold {
      0%, 100% { opacity: 1; }
    }
    @keyframes ${className}-clear {
      0% { opacity: 1; }
      100% { opacity: 0; transform: scale(0.5); }
    }
    @keyframes ${className}-loop {
      0%, ${(buildMs / totalMs * 100).toFixed(1)}% { animation: ${className}-build ${buildMs}ms forwards; }
      ${(buildMs / totalMs * 100).toFixed(1)}%, ${((buildMs + holdMs) / totalMs * 100).toFixed(1)}% { animation: ${className}-hold ${holdMs}ms; }
      ${((buildMs + holdMs) / totalMs * 100).toFixed(1)}%, 100% { animation: ${className}-clear ${(totalMs - buildMs - holdMs)}ms forwards; }
    }
    .${className} { animation: ${className}-loop ${totalMs}ms infinite; }
    @media (prefers-reduced-motion: reduce) {
      .${className} { animation: none !important; opacity: 1 !important; transform: none !important; }
    }
  ]]></style>`;
}

function writeCard(name, svgContent, mode) {
  const filename = `${name}-${mode}.svg`;
  fs.writeFileSync(path.join(CARDS_DIR, filename), svgContent);
}

function wrapSVG(content, width, height, fontCSS = '') {
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" shape-rendering="crispEdges" text-rendering="geometricPrecision">
  <defs>${fontCSS}</defs>
  ${content}
</svg>`;
}

async function renderHeader(mode) {
  const c = getColors(mode);
  const fontDataUrl = await loadFontSubset('VEERA');
  const fontCSS = fontDataUrl ? `@font-face { font-family: '${FONT_FAMILY}'; src: url('${fontDataUrl}') format('woff2'); font-weight: 700; }` : '';

  const gridCols = 40;
  const gridRows = 40;
  const squareSize = 8;
  const gap = 1;
  const startX = 40;
  const startY = 40;

  const pixels = await loadPhotoPixels();

  let photoGrid = '';
  for (let row = 0; row < gridRows; row++) {
    for (let col = 0; col < gridCols; col++) {
      const x = startX + col * (squareSize + gap);
      const y = startY + row * (squareSize + gap);
      let shadeIdx = 0;
      if (pixels) {
        const pixelValue = pixels[row * 40 + col];
        shadeIdx = Math.min(Math.floor((pixelValue / 255) * (c.squares.length - 1)), c.squares.length - 1);
      } else {
        shadeIdx = hashString(`${row},${col}`, c.squares.length);
      }
      const delay = (row * gridCols + col) * 8;
      photoGrid += `<rect class="sq sq-${row * gridCols + col}" x="${x}" y="${y}" width="${squareSize}" height="${squareSize}" rx="1" fill="${c.squares[shadeIdx]}" />`;
    }
  }

  const nameText = 'VEERA';
  const pixelFont = [
    '█████ █   █ █████ █   █ ████ ',
    '█   █ █   █ █     █   █ █   █',
    '█████ █   █ ████  █████ ████ ',
    '█   █ █   █ █     █   █ █  █ ',
    '█   █ █████ █████ █   █ █   █',
  ];
  const nameStartX = 40;
  const nameStartY = 200;
  const pixelSize = 16;

  let nameGrid = '';
  let pixelIndex = 0;
  pixelFont.forEach((row, r) => {
    [...row].forEach((ch, col) => {
      if (ch === '█') {
        const x = nameStartX + col * pixelSize;
        const y = nameStartY + r * pixelSize;
        const delay = pixelIndex * 15;
        nameGrid += `<rect class="sq sq-${pixelIndex}" x="${x}" y="${y}" width="${pixelSize - 1}" height="${pixelSize - 1}" fill="${c.text}" />`;
        pixelIndex++;
      }
    });
  });

  const roleY = nameStartY + 5 * pixelSize + 30;
  const locationY = roleY + 30;

  const cycleDur = 12000;
  const buildDur = 3000;
  const holdDur = 6000;

  const content = `
    <rect width="${WIDTH_FULL}" height="420" fill="${c.cardBg}" />
    <rect x="1" y="1" width="${WIDTH_FULL - 2}" height="418" fill="none" stroke="${c.border}" stroke-width="2" />
    ${rippleAnimation(gridCols * gridRows, 50, 8, 300)}
    ${rippleAnimation(pixelIndex, 50, 15, 400)}
    ${photoGrid}
    ${nameGrid}
    <text x="${nameStartX}" y="${roleY}" font-family="${FONT_FAMILY}" font-size="20" font-weight="500" fill="${c.textSecondary}" class="cycle">${esc(config.role)}</text>
    <text x="${nameStartX}" y="${locationY}" font-family="${FONT_FAMILY}" font-size="16" fill="${c.textSecondary}" class="cycle">${esc(config.location)}</text>
    ${cycleAnimation(buildDur, holdDur, cycleDur, 'cycle')}
  `;

  return wrapSVG(content, WIDTH_FULL, 420, fontCSS);
}

async function renderAbout(mode) {
  const c = getColors(mode);
  const fontDataUrl = await loadFontSubset('ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789:.-()[]>');
  const fontCSS = fontDataUrl ? `@font-face { font-family: '${FONT_FAMILY}'; src: url('${fontDataUrl}') format('woff2'); font-weight: 400; }` : '';

  const messages = config.about;
  const now = new Date();
  const lines = messages.map((msg, i) => {
    const date = new Date(now.getTime() - (messages.length - 1 - i) * 7 * 24 * 60 * 60 * 1000);
    const dateStr = date.toISOString().split('T')[0];
    const hash = shortHash(msg);
    const isHead = i === 0 ? ' (HEAD -> main)' : '';
    return { hash, msg, date: dateStr, isHead };
  });

  const lineHeight = 28;
  const startY = 60;
  const contentWidth = WIDTH_FULL - 80;
  const graphX = 60;

  let content = `
    <rect width="${WIDTH_FULL}" height="${80 + lines.length * lineHeight}" fill="${c.cardBg}" />
    <rect x="1" y="1" width="${WIDTH_FULL - 2}" height="${78 + lines.length * lineHeight}" fill="none" stroke="${c.border}" stroke-width="2" />
    <text x="40" y="40" font-family="${FONT_FAMILY}" font-size="16" font-weight="600" fill="${c.textSecondary}" letter-spacing="2">git log --graph --oneline</text>
  `;

  lines.forEach((line, i) => {
    const y = startY + i * lineHeight;
    const delay = i * 200;
    const branchX = graphX;
    const commitX = graphX + 20;
    const msgX = commitX + 80;

    content += `
      <circle class="cycle sq-${i}" cx="${branchX}" cy="${y + 8}" r="5" fill="${c.text}" />
      ${i < lines.length - 1 ? `<line class="cycle sq-${i + lines.length}" x1="${branchX}" y1="${y + 13}" x2="${branchX}" y2="${y + lineHeight + 3}" stroke="${c.textSecondary}" stroke-width="2" stroke-dasharray="4 4" />` : ''}
      <text class="cycle sq-${i + lines.length * 2}" x="${commitX}" y="${y + 14}" font-family="${FONT_FAMILY}" font-size="12" fill="${c.textSecondary}">${line.hash}${line.isHead}</text>
      <text class="cycle sq-${i + lines.length * 3}" x="${msgX}" y="${y + 14}" font-family="${FONT_FAMILY}" font-size="13" fill="${c.text}">${esc(line.msg)}${line.isHead}</text>
      <text class="cycle sq-${i + lines.length * 4}" x="${WIDTH_FULL - 140}" y="${y + 14}" font-family="${FONT_FAMILY}" font-size="11" fill="${c.textSecondary}" text-anchor="end">${line.date}</text>
    `;
  });

  const totalItems = lines.length * 5;
  const cycleDur = 12000;
  const buildDur = Math.min(3000, totalItems * 100);
  const holdDur = cycleDur - buildDur - 2000;

  content += `${rippleAnimation(totalItems, 100, 50, 300)}
  ${cycleAnimation(buildDur, holdDur, cycleDur, 'cycle')}`;

  return wrapSVG(content, WIDTH_FULL, 80 + lines.length * lineHeight, fontCSS);
}

async function renderStack(mode) {
  const c = getColors(mode);
  const fontDataUrl = await loadFontSubset(config.stack.join(' '));
  const fontCSS = fontDataUrl ? `@font-face { font-family: '${FONT_FAMILY}'; src: url('${fontDataUrl}') format('woff2'); font-weight: 500; }` : '';

  const tilesPerRow = 8;
  const tileSize = 120;
  const tileGap = 20;
  const startX = (WIDTH_FULL - (tilesPerRow * tileSize + (tilesPerRow - 1) * tileGap)) / 2;
  const startY = 60;
  const rows = Math.ceil(config.stack.length / tilesPerRow);
  const height = startY + rows * (tileSize + tileGap) + 40;

  let content = `
    <rect width="${WIDTH_FULL}" height="${height}" fill="${c.cardBg}" />
    <rect x="1" y="1" width="${WIDTH_FULL - 2}" height="${height - 2}" fill="none" stroke="${c.border}" stroke-width="2" />
    <text x="${WIDTH_FULL / 2}" y="40" font-family="${FONT_FAMILY}" font-size="18" font-weight="600" fill="${c.textSecondary}" text-anchor="middle" letter-spacing="2">TECH STACK</text>
  `;

  let tileIndex = 0;
  config.stack.forEach((tool, i) => {
    const row = Math.floor(i / tilesPerRow);
    const col = i % tilesPerRow;
    const x = startX + col * (tileSize + tileGap);
    const y = startY + row * (tileSize + tileGap);
    const delay = tileIndex * 80;

    let iconSvg = '';
    try {
      const icon = getSimpleIcon(tool.toLowerCase().replace(/[.+]/g, ''));
      if (icon) {
        iconSvg = icon.svg.replace(/width="[^"]*"/, 'width="48"').replace(/height="[^"]*"/, 'height="48"').replace(/fill="[^"]*"/, `fill="${c.text}"`);
      }
    } catch {
      iconSvg = `<rect x="36" y="36" width="48" height="48" rx="8" fill="${c.squares[3]}"/><text x="60" y="68" font-family="${FONT_FAMILY}" font-size="20" fill="${c.cardBg}" text-anchor="middle">${tool.charAt(0)}</text>`;
    }

    content += `
      <g class="cycle sq-${tileIndex}" transform="translate(${x}, ${y})">
        <rect width="${tileSize}" height="${tileSize}" rx="12" fill="${c.squares[0]}" stroke="${c.border}" stroke-width="1.5" />
        ${iconSvg}
        <text x="${tileSize / 2}" y="${tileSize - 20}" font-family="${FONT_FAMILY}" font-size="12" font-weight="500" fill="${c.text}" text-anchor="middle">${esc(tool)}</text>
      </g>
    `;
    tileIndex++;
  });

  const cycleDur = 12000;
  const buildDur = Math.min(3000, tileIndex * 80 + 500);
  const holdDur = cycleDur - buildDur - 2000;

  content += `${rippleAnimation(tileIndex, 100, 80, 400)}
  ${cycleAnimation(buildDur, holdDur, cycleDur, 'cycle')}`;

  return wrapSVG(content, WIDTH_FULL, height, fontCSS);
}

function calculateLogScale(value, maxValue, minHeight = 10, maxHeight = 200) {
  if (value <= 0) return minHeight;
  const logMax = Math.log(maxValue + 1);
  const logVal = Math.log(value + 1);
  return minHeight + (logVal / logMax) * (maxHeight - minHeight);
}

async function renderStats(mode) {
  const c = getColors(mode);
  const fontDataUrl = await loadFontSubset('0123456789COMMITSPRISUESSTARSREPOS');
  const fontCSS = fontDataUrl ? `@font-face { font-family: '${FONT_FAMILY}'; src: url('${fontDataUrl}') format('woff2'); font-weight: 700; }` : '';

  const stats = githubData?.contributions || {
    totalCommits: 0,
    totalPRs: 0,
    totalIssues: 0,
    totalRepos: 0
  };

  const items = [
    { value: stats.totalCommits, label: 'COMMITS' },
    { value: stats.totalPRs, label: 'PULL REQS' },
    { value: stats.totalIssues, label: 'ISSUES' },
    { value: githubData?.user?.followers || 0, label: 'FOLLOWERS' },
    { value: stats.totalRepos, label: 'REPOS' }
  ];

  const maxVal = Math.max(...items.map(i => i.value), 1);
  const barWidth = 60;
  const barGap = 20;
  const maxHeight = 220;
  const baseY = 300;
  const startX = (WIDTH_HALF - (items.length * barWidth + (items.length - 1) * barGap)) / 2;

  let content = `
    <rect width="${WIDTH_HALF}" height="420" fill="${c.cardBg}" />
    <rect x="1" y="1" width="${WIDTH_HALF - 2}" height="418" fill="none" stroke="${c.border}" stroke-width="2" />
    <text x="${WIDTH_HALF / 2}" y="40" font-family="${FONT_FAMILY}" font-size="18" font-weight="600" fill="${c.textSecondary}" text-anchor="middle" letter-spacing="2">STATISTICS</text>
  `;

  if (!githubData) {
    content += `<text x="${WIDTH_HALF / 2}" y="200" font-family="${FONT_FAMILY}" font-size="14" fill="${c.textSecondary}" text-anchor="middle">Sample data</text>`;
  }

  items.forEach((item, i) => {
    const x = startX + i * (barWidth + barGap);
    const height = calculateLogScale(item.value, maxVal, 20, maxHeight);
    const y = baseY - height;
    const delay = i * 150;

    content += `
      <g class="cycle sq-${i}" transform="translate(${x}, ${y})">
        <rect width="${barWidth}" height="${height}" rx="4 4 0 0" fill="${c.squares[3]}" />
        <text x="${barWidth / 2}" y="${height + 25}" font-family="${FONT_FAMILY}" font-size="11" font-weight="600" fill="${c.textSecondary}" text-anchor="middle">${esc(item.label)}</text>
        <text x="${barWidth / 2}" y="${height - 10}" font-family="${FONT_FAMILY}" font-size="18" font-weight="700" fill="${c.text}" text-anchor="middle">${item.value.toLocaleString()}</text>
      </g>
    `;
  });

  const cycleDur = 11000;
  const buildDur = 2500;
  const holdDur = cycleDur - buildDur - 1500;

  content += `${rippleAnimation(items.length, 100, 150, 500)}
  ${cycleAnimation(buildDur, holdDur, cycleDur, 'cycle')}`;

  return wrapSVG(content, WIDTH_HALF, 420, fontCSS);
}

async function renderLanguages(mode) {
  const c = getColors(mode);
  const fontDataUrl = await loadFontSubset('ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789%');
  const fontCSS = fontDataUrl ? `@font-face { font-family: '${FONT_FAMILY}'; src: url('${fontDataUrl}') format('woff2'); font-weight: 500; }` : '';

  const repos = githubData?.repositories?.nodes || [];
  const langSizes = {};
  repos.forEach(repo => {
    repo.languages?.edges?.forEach(edge => {
      const name = edge.node.name;
      const size = edge.size;
      langSizes[name] = (langSizes[name] || 0) + size;
    });
  });

  const sortedLangs = Object.entries(langSizes)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10);

  const total = sortedLangs.reduce((sum, [, size]) => sum + size, 0) || 1;

  const gridSize = 10;
  const cellSize = 40;
  const cellGap = 4;
  const gridWidth = gridSize * cellSize + (gridSize - 1) * cellGap;
  const startX = (WIDTH_HALF - gridWidth) / 2;
  const startY = 80;

  let content = `
    <rect width="${WIDTH_HALF}" height="420" fill="${c.cardBg}" />
    <rect x="1" y="1" width="${WIDTH_HALF - 2}" height="418" fill="none" stroke="${c.border}" stroke-width="2" />
    <text x="${WIDTH_HALF / 2}" y="40" font-family="${FONT_FAMILY}" font-size="18" font-weight="600" fill="${c.textSecondary}" text-anchor="middle" letter-spacing="2">LANGUAGES</text>
  `;

  if (!githubData || total === 1) {
    content += `<text x="${WIDTH_HALF / 2}" y="200" font-family="${FONT_FAMILY}" font-size="14" fill="${c.textSecondary}" text-anchor="middle">Sample data</text>`;
  }

  let cellIndex = 0;
  let filled = 0;
  sortedLangs.forEach(([lang, size], langIdx) => {
    const percent = Math.round((size / total) * 100);
    const cellsForLang = Math.max(1, Math.round((size / total) * 100));
    const color = c.squares[Math.min(langIdx, c.squares.length - 1)];

    for (let i = 0; i < cellsForLang && filled < 100; i++) {
      const row = Math.floor(filled / gridSize);
      const col = filled % gridSize;
      const x = startX + col * (cellSize + cellGap);
      const y = startY + row * (cellSize + cellGap);
      const delay = cellIndex * 30;

      content += `
        <rect class="sq sq-${cellIndex}" x="${x}" y="${y}" width="${cellSize}" height="${cellSize}" rx="4" fill="${color}" />
      `;
      cellIndex++;
      filled++;
    }
  });

  while (filled < 100) {
    const row = Math.floor(filled / gridSize);
    const col = filled % gridSize;
    const x = startX + col * (cellSize + cellGap);
    const y = startY + row * (cellSize + cellGap);
    const delay = cellIndex * 30;

    content += `
      <rect class="sq sq-${cellIndex}" x="${x}" y="${y}" width="${cellSize}" height="${cellSize}" rx="4" fill="${c.squares[0]}" stroke="${c.border}" stroke-width="1" />
    `;
    cellIndex++;
    filled++;
  }

  const legendY = startY + gridSize * (cellSize + cellGap) + 30;
  sortedLangs.forEach(([lang, size], i) => {
    const percent = Math.round((size / total) * 100);
    const color = c.squares[Math.min(i, c.squares.length - 1)];
    const row = Math.floor(i / 2);
    const col = i % 2;
    const lx = startX + col * 180;
    const ly = legendY + row * 28;

    content += `
      <rect class="cycle" x="${lx}" y="${ly}" width="16" height="16" rx="3" fill="${color}" />
      <text class="cycle" x="${lx + 22}" y="${ly + 13}" font-family="${FONT_FAMILY}" font-size="12" fill="${c.text}">${esc(lang)}</text>
      <text class="cycle" x="${lx + 160}" y="${ly + 13}" font-family="${FONT_FAMILY}" font-size="12" fill="${c.textSecondary}" text-anchor="end">${percent}%</text>
    `;
  });

  const cycleDur = 13000;
  const buildDur = Math.min(3500, cellIndex * 30 + 500);
  const holdDur = cycleDur - buildDur - 2000;

  content += `${rippleAnimation(cellIndex, 50, 30, 200)}
  ${cycleAnimation(buildDur, holdDur, cycleDur, 'cycle')}`;

  return wrapSVG(content, WIDTH_HALF, 420, fontCSS);
}

async function renderStreak(mode) {
  const c = getColors(mode);
  const fontDataUrl = await loadFontSubset('0123456789TOTALCURRENTLONGESTSTREAKDAYSCONTRIBUTIONS');
  const fontCSS = fontDataUrl ? `@font-face { font-family: '${FONT_FAMILY}'; src: url('${fontDataUrl}') format('woff2'); font-weight: 500; }` : '';

  const cal = githubData?.contributions?.calendar;
  const weeks = cal?.weeks || [];
  const totalContributions = cal?.totalContributions || 0;

  let days = [];
  weeks.forEach(week => {
    week.contributionDays.forEach(day => {
      days.push({ date: day.date, count: day.contributionCount });
    });
  });

  let currentStreak = 0;
  let longestStreak = 0;
  let tempStreak = 0;
  const today = new Date().toISOString().split('T')[0];

  days.forEach((day, i) => {
    if (day.count > 0) {
      tempStreak++;
      longestStreak = Math.max(longestStreak, tempStreak);
      if (day.date <= today && (i === days.length - 1 || days[i + 1].date > today || days[i + 1].count > 0)) {
        currentStreak = tempStreak;
      }
    } else {
      tempStreak = 0;
    }
  });

  const gridCols = 53;
  const gridRows = 7;
  const cellSize = 11;
  const cellGap = 2;
  const startX = 60;
  const startY = 60;

  let content = `
    <rect width="${WIDTH_FULL}" height="320" fill="${c.cardBg}" />
    <rect x="1" y="1" width="${WIDTH_FULL - 2}" height="318" fill="none" stroke="${c.border}" stroke-width="2" />
    <text x="${WIDTH_FULL / 2}" y="35" font-family="${FONT_FAMILY}" font-size="18" font-weight="600" fill="${c.textSecondary}" text-anchor="middle" letter-spacing="2">CONTRIBUTION STREAK</text>
  `;

  if (!githubData) {
    content += `<text x="${WIDTH_FULL / 2}" y="160" font-family="${FONT_FAMILY}" font-size="14" fill="${c.textSecondary}" text-anchor="middle">Sample data</text>`;
  }

  let cellIndex = 0;
  days.forEach((day, i) => {
    const col = Math.floor(i / 7);
    const row = i % 7;
    if (col >= gridCols) return;
    const x = startX + col * (cellSize + cellGap);
    const y = startY + row * (cellSize + cellGap);
    const color = day.count > 0 ? c.squares[Math.min(3 + Math.floor(day.count / 5), c.squares.length - 1)] : c.squares[0];
    const delay = cellIndex * 5;

    content += `
      <rect class="sq sq-${cellIndex}" x="${x}" y="${y}" width="${cellSize}" height="${cellSize}" rx="2" fill="${color}" />
    `;
    cellIndex++;
  });

  const statsX = startX + gridCols * (cellSize + cellGap) + 40;
  const statsY = startY + 40;

  content += `
    <text x="${statsX}" y="${statsY}" font-family="${FONT_FAMILY}" font-size="14" font-weight="600" fill="${c.textSecondary}">TOTAL CONTRIBUTIONS</text>
    <text x="${statsX}" y="${statsY + 30}" font-family="${FONT_FAMILY}" font-size="36" font-weight="700" fill="${c.text}" class="cycle">${totalContributions.toLocaleString()}</text>
    <text x="${statsX}" y="${statsY + 70}" font-family="${FONT_FAMILY}" font-size="14" font-weight="600" fill="${c.textSecondary}">CURRENT STREAK</text>
    <text x="${statsX}" y="${statsY + 100}" font-family="${FONT_FAMILY}" font-size="28" font-weight="700" fill="${c.squares[3]}" class="cycle">${currentStreak} days</text>
    <text x="${statsX}" y="${statsY + 140}" font-family="${FONT_FAMILY}" font-size="14" font-weight="600" fill="${c.textSecondary}">LONGEST STREAK</text>
    <text x="${statsX}" y="${statsY + 170}" font-family="${FONT_FAMILY}" font-size="28" font-weight="700" fill="${c.squares[4]}" class="cycle">${longestStreak} days</text>
  `;

  const cycleDur = 12000;
  const buildDur = Math.min(3000, cellIndex * 5 + 500);
  const holdDur = cycleDur - buildDur - 2000;

  content += `${rippleAnimation(cellIndex, 20, 5, 150)}
  ${cycleAnimation(buildDur, holdDur, cycleDur, 'cycle')}`;

  return wrapSVG(content, WIDTH_FULL, 320, fontCSS);
}

async function renderProjectsHeading(mode) {
  const c = getColors(mode);
  const fontDataUrl = await loadFontSubset('PROJECTS');
  const fontCSS = fontDataUrl ? `@font-face { font-family: '${FONT_FAMILY}'; src: url('${fontDataUrl}') format('woff2'); font-weight: 700; }` : '';

  const content = `
    <rect width="${WIDTH_FULL}" height="80" fill="${c.cardBg}" />
    <rect x="1" y="1" width="${WIDTH_FULL - 2}" height="78" fill="none" stroke="${c.border}" stroke-width="2" />
    <text x="${WIDTH_FULL / 2}" y="52" font-family="${FONT_FAMILY}" font-size="28" font-weight="700" fill="${c.text}" text-anchor="middle" letter-spacing="4">PROJECTS</text>
  `;

  return wrapSVG(content, WIDTH_FULL, 80, fontCSS);
}

async function renderProjectCard(project, index, mode) {
  const c = getColors(mode);
  const text = `${project.name} ${project.description} ${project.language} ${project.tags.join(' ')}`;
  const fontDataUrl = await loadFontSubset(text);
  const fontCSS = fontDataUrl ? `@font-face { font-family: '${FONT_FAMILY}'; src: url('${fontDataUrl}') format('woff2'); font-weight: 500; }` : '';

  const height = 180;
  const delayBase = index * 200;

  let langColor = '#586069';
  try {
    const icon = getSimpleIcon(project.language.toLowerCase());
    if (icon && icon.hex) langColor = `#${icon.hex}`;
  } catch {}

  const content = `
    <rect width="${WIDTH_HALF}" height="${height}" fill="${c.cardBg}" />
    <rect x="1" y="1" width="${WIDTH_HALF - 2}" height="${height - 2}" fill="none" stroke="${c.border}" stroke-width="2" rx="8" />
    <text class="cycle sq-${delayBase}" x="24" y="40" font-family="${FONT_FAMILY}" font-size="16" font-weight="700" fill="${c.text}">${esc(project.name)}</text>
    <text class="cycle sq-${delayBase + 1}" x="24" y="70" font-family="${FONT_FAMILY}" font-size="12" fill="${c.textSecondary}" width="${WIDTH_HALF - 48}">${esc(project.description)}</text>
    <g class="cycle sq-${delayBase + 2}" transform="translate(24, 100)">
      <circle cx="6" cy="6" r="6" fill="${langColor}" />
      <text x="18" y="11" font-family="${FONT_FAMILY}" font-size="11" fill="${c.textSecondary}">${esc(project.language)}</text>
    </g>
    <g class="cycle sq-${delayBase + 3}" transform="translate(24, 130)">
      ${project.tags.map((tag, i) => `
        <rect x="${i * 90}" y="0" width="80" height="22" rx="11" fill="${c.squares[1]}" stroke="${c.border}" stroke-width="1" />
        <text x="${i * 90 + 40}" y="15" font-family="${FONT_FAMILY}" font-size="10" fill="${c.textSecondary}" text-anchor="middle">${esc(tag)}</text>
      `).join('')}
    </g>
  `;

  const cycleDur = 11000;
  const buildDur = 2000;
  const holdDur = cycleDur - buildDur - 1500;

  return wrapSVG(content + `${rippleAnimation(4, 100, 100, 300)}
  ${cycleAnimation(buildDur, holdDur, cycleDur, 'cycle')}`, WIDTH_HALF, height, fontCSS);
}

async function renderLinks(mode) {
  const c = getColors(mode);
  const fontDataUrl = await loadFontSubset('INSTAGRAMGITHUBLINKEDINEMAIL');
  const fontCSS = fontDataUrl ? `@font-face { font-family: '${FONT_FAMILY}'; src: url('${fontDataUrl}') format('woff2'); font-weight: 600; }` : '';

  const buttonWidth = 280;
  const buttonHeight = 80;
  const gap = 20;
  const startX = (WIDTH_FULL - (4 * buttonWidth + 3 * gap)) / 2;

  let content = `
    <rect width="${WIDTH_FULL}" height="${buttonHeight + 40}" fill="${c.cardBg}" />
    <rect x="1" y="1" width="${WIDTH_FULL - 2}" height="${buttonHeight + 38}" fill="none" stroke="${c.border}" stroke-width="2" />
  `;

  config.links.forEach((link, i) => {
    const x = startX + i * (buttonWidth + gap);
    const y = 20;
    const delay = i * 150;

    let iconSvg = '';
    try {
      const icon = getSimpleIcon(link.icon);
      if (icon) {
        iconSvg = icon.svg.replace(/width="[^"]*"/, 'width="28"').replace(/height="[^"]*"/, 'height="28"').replace(/fill="[^"]*"/, `fill="${c.text}"`);
      }
    } catch {
      iconSvg = `<rect x="0" y="0" width="28" height="28" rx="4" fill="${c.squares[3]}"/><text x="14" y="20" font-family="${FONT_FAMILY}" font-size="16" fill="${c.cardBg}" text-anchor="middle">${link.label.charAt(0)}</text>`;
    }

    content += `
      <a href="${link.url}" target="_blank" rel="noopener">
        <g class="cycle sq-${i}" transform="translate(${x}, ${y})">
          <rect width="${buttonWidth}" height="${buttonHeight}" rx="12" fill="${c.squares[1]}" stroke="${c.border}" stroke-width="1.5" />
          ${iconSvg}
          <text x="${buttonWidth / 2 + 18}" y="${buttonHeight / 2 + 5}" font-family="${FONT_FAMILY}" font-size="14" font-weight="600" fill="${c.text}" text-anchor="middle">${esc(link.label)}</text>
        </g>
      </a>
    `;
  });

  const cycleDur = 10000;
  const buildDur = 1500;
  const holdDur = cycleDur - buildDur - 1000;

  content += `${rippleAnimation(config.links.length, 100, 150, 300)}
  ${cycleAnimation(buildDur, holdDur, cycleDur, 'cycle')}`;

  return wrapSVG(content, WIDTH_FULL, buttonHeight + 40, fontCSS);
}

async function renderFooter(mode) {
  const c = getColors(mode);
  const fontDataUrl = await loadFontSubset('git push origin main Everything up-to-date');
  const fontCSS = fontDataUrl ? `@font-face { font-family: '${FONT_FAMILY}'; src: url('${fontDataUrl}') format('woff2'); font-weight: 500; }` : '';

  const barWidth = 600;
  const barHeight = 12;
  const startX = (WIDTH_FULL - barWidth) / 2;
  const startY = 60;
  const segments = 40;

  let content = `
    <rect width="${WIDTH_FULL}" height="160" fill="${c.cardBg}" />
    <rect x="1" y="1" width="${WIDTH_FULL - 2}" height="158" fill="none" stroke="${c.border}" stroke-width="2" />
    <text x="${WIDTH_FULL / 2}" y="40" font-family="${FONT_FAMILY}" font-size="16" font-weight="500" fill="${c.textSecondary}" text-anchor="middle" letter-spacing="1">$ git push origin main</text>
  `;

  for (let i = 0; i < segments; i++) {
    const x = startX + i * (barWidth / segments);
    const delay = i * 40;
    content += `
      <rect class="sq sq-${i}" x="${x}" y="${startY}" width="${barWidth / segments - 1}" height="${barHeight}" rx="2" fill="${c.squares[3]}" />
    `;
  }

  content += `
    <text class="cycle sq-${segments}" x="${WIDTH_FULL / 2}" y="${startY + 50}" font-family="${FONT_FAMILY}" font-size="14" fill="${c.textSecondary}" text-anchor="middle">Everything up-to-date</text>
  `;

  const cycleDur = 10000;
  const buildDur = segments * 40 + 200;
  const holdDur = cycleDur - buildDur - 1500;

  content += `${rippleAnimation(segments + 1, 50, 40, 200)}
  ${cycleAnimation(buildDur, holdDur, cycleDur, 'cycle')}`;

  return wrapSVG(content, WIDTH_FULL, 160, fontCSS);
}

async function generateREADME() {
  const cards = [
    { name: 'header', width: '100%' },
    { name: 'about', width: '100%' },
    { name: 'stack', width: '100%' },
    { name: 'stats', width: '49%' },
    { name: 'languages', width: '49%' },
    { name: 'streak', width: '100%' },
    { name: 'projects-heading', width: '100%' },
    { name: 'project-0', width: '49%' },
    { name: 'project-1', width: '49%' },
    { name: 'project-2', width: '49%' },
    { name: 'project-3', width: '49%' },
    { name: 'links', width: '100%' },
    { name: 'footer', width: '100%' },
  ];

  let md = '';
  let i = 0;

  while (i < cards.length) {
    const card = cards[i];
    if (card.width === '100%') {
      md += `<picture>\n  <source media="(prefers-color-scheme: dark)" srcset="profile/cards/${card.name}-dark.svg">\n  <img src="profile/cards/${card.name}-light.svg" width="100%" alt="${card.name}">\n</picture>\n\n`;
      i++;
    } else if (card.width === '49%' && i + 1 < cards.length && cards[i + 1].width === '49%') {
      md += `<table><tr>\n`;
      md += `<td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="profile/cards/${card.name}-dark.svg"><img src="profile/cards/${card.name}-light.svg" width="100%" alt="${card.name}"></picture></td>\n`;
      md += `<td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="profile/cards/${cards[i+1].name}-dark.svg"><img src="profile/cards/${cards[i+1].name}-light.svg" width="100%" alt="${cards[i+1].name}"></picture></td>\n`;
      md += `</tr></table>\n\n`;
      i += 2;
    } else {
      md += `<picture>\n  <source media="(prefers-color-scheme: dark)" srcset="profile/cards/${card.name}-dark.svg">\n  <img src="profile/cards/${card.name}-light.svg" width="${card.width}" alt="${card.name}">\n</picture>\n\n`;
      i++;
    }
  }

  fs.writeFileSync(README_PATH, md);
  console.log('README.md generated');
}

async function main() {
  console.log('Rendering cards...');

  for (const mode of ['light', 'dark']) {
    console.log(`  Rendering ${mode} mode...`);

    const header = await renderHeader(mode);
    writeCard('header', header, mode);

    const about = await renderAbout(mode);
    writeCard('about', about, mode);

    const stack = await renderStack(mode);
    writeCard('stack', stack, mode);

    const stats = await renderStats(mode);
    writeCard('stats', stats, mode);

    const languages = await renderLanguages(mode);
    writeCard('languages', languages, mode);

    const streak = await renderStreak(mode);
    writeCard('streak', streak, mode);

    const projectsHeading = await renderProjectsHeading(mode);
    writeCard('projects-heading', projectsHeading, mode);

    for (let i = 0; i < config.projects.length; i++) {
      const projectCard = await renderProjectCard(config.projects[i], i, mode);
      writeCard(`project-${i}`, projectCard, mode);
    }

    const links = await renderLinks(mode);
    writeCard('links', links, mode);

    const footer = await renderFooter(mode);
    writeCard('footer', footer, mode);
  }

  await generateREADME();
  console.log('All cards rendered successfully!');
}

main().catch(console.error);