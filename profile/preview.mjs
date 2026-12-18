import fs from 'fs';
import path from 'path';
import http from 'http';

const CARDS_DIR = path.resolve('profile/cards');
const README_PATH = path.resolve('README.md');
const PREVIEW_PORT = 3000;

function generatePreviewHTML() {
  const readme = fs.readFileSync(README_PATH, 'utf-8');
  const cards = fs.readdirSync(CARDS_DIR).filter(f => f.endsWith('.svg')).sort();

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>GitHub Profile Cards Preview</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #f5f5f5; padding: 20px; }
    .container { max-width: 1320px; margin: 0 auto; }
    h1 { margin-bottom: 20px; color: #333; }
    .mode-toggle { margin-bottom: 20px; padding: 15px; background: white; border-radius: 8px; box-shadow: 0 2px 4px rgba(0,0,0,0.1); }
    .mode-toggle label { display: inline-flex; align-items: center; gap: 8px; cursor: pointer; font-weight: 500; }
    .preview-section { background: white; border-radius: 8px; box-shadow: 0 2px 4px rgba(0,0,0,0.1); padding: 20px; margin-bottom: 20px; }
    .preview-section h2 { margin-bottom: 15px; padding-bottom: 10px; border-bottom: 1px solid #eee; color: #333; }
    .card-grid { display: flex; flex-direction: column; gap: 15px; }
    .card-row { display: flex; gap: 10px; flex-wrap: wrap; }
    .card-item { flex: 1; min-width: 300px; background: #fafafa; border-radius: 4px; padding: 10px; border: 1px solid #eee; }
    .card-item img { max-width: 100%; height: auto; display: block; }
    .card-label { font-size: 12px; color: #666; margin-top: 5px; text-align: center; }
    .dark-mode .preview-section { background: #1e1e1e; }
    .dark-mode .card-item { background: #2a2a2a; border-color: #444; }
    .dark-mode .card-label { color: #aaa; }
    .dark-mode h2 { color: #fff; }
    .dark-mode body { background: #141414; color: #fff; }
    .readme-preview { white-space: pre-wrap; font-family: monospace; font-size: 12px; background: #fafafa; padding: 15px; border-radius: 4px; overflow-x: auto; }
    .dark-mode .readme-preview { background: #2a2a2a; }
  </style>
</head>
<body>
  <div class="container">
    <h1>GitHub Profile Cards Preview</h1>
    
    <div class="mode-toggle">
      <label>
        <input type="checkbox" id="darkModeToggle" onchange="toggleDarkMode(this.checked)">
        Dark Mode
      </label>
      <span style="margin-left: 20px; font-size: 14px; color: #666;">Simulates GitHub's prefers-color-scheme</span>
    </div>

    <div class="preview-section">
      <h2>README Preview (as it appears on GitHub)</h2>
      <div class="readme-preview" id="readmePreview">${escapeHtml(readme)}</div>
    </div>

    <div class="preview-section">
      <h2>Individual Cards</h2>
      <div class="card-grid">
        ${cards.map(card => {
          const name = card.replace(/\.(light|dark)\.svg$/, '');
          const mode = card.includes('-dark') ? 'dark' : 'light';
          return `
          <div class="card-row">
            <div class="card-item">
              <img src="/cards/${card}" alt="${name}-${mode}">
              <div class="card-label">${name}-${mode}.svg</div>
            </div>
          </div>`;
        }).join('')}
      </div>
    </div>
  </div>

  <script>
    function toggleDarkMode(isDark) {
      document.body.classList.toggle('dark-mode', isDark);
      // Update README preview to show dark mode images
      const readmePreview = document.getElementById('readmePreview');
      if (isDark) {
        readmePreview.innerHTML = escapeHtml(readmePreview.dataset.dark);
      } else {
        readmePreview.innerHTML = escapeHtml(readmePreview.dataset.light);
      }
    }

    function escapeHtml(text) {
      const div = document.createElement('div');
      div.textContent = text;
      return div.innerHTML;
    }

    // Store both versions
    const readmePreview = document.getElementById('readmePreview');
    readmePreview.dataset.light = readmePreview.textContent;
    const darkReadme = readmePreview.textContent.replace(/-light\.svg/g, '-dark.svg');
    readmePreview.dataset.dark = darkReadme;
  </script>
</body>
</html>`;
}

const server = http.createServer((req, res) => {
  if (req.url === '/' || req.url === '/index.html') {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end(generatePreviewHTML());
  } else if (req.url.startsWith('/cards/')) {
    const filePath = path.join(CARDS_DIR, req.url.replace('/cards/', ''));
    if (fs.existsSync(filePath)) {
      const content = fs.readFileSync(filePath);
      res.writeHead(200, { 'Content-Type': 'image/svg+xml' });
      res.end(content);
    } else {
      res.writeHead(404);
      res.end('Not found');
    }
  } else {
    res.writeHead(404);
    res.end('Not found');
  }
});

server.listen(PREVIEW_PORT, () => {
  console.log(`Preview server running at http://localhost:${PREVIEW_PORT}`);
  console.log('Press Ctrl+C to stop');
});