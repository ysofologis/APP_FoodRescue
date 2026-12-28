// Accessibility regression gate (WCAG 2.2 AA via axe-core).
// Serves the built frontend from dist/, drives a headless Chrome over CDP,
// runs axe on every public route and exits non-zero on any violation.
// Usage: npm run build && npm run a11y [-- --chrome /path/to/chrome]
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import os from 'node:os';
import process from 'node:process';

// Node 20 has no global WebSocket; fall back to the devDependency.
const WS = globalThis.WebSocket ?? (await import('ws')).default;

const DIST = path.resolve('dist/food-rescue-frontend/browser');
const ROUTES = ['/', '/impact', '/login', '/donor', '/recipient', '/donor/register', '/recipient/register', '/logistics', '/trust', '/analytics/donor', '/analytics/recipient', '/analytics/report'];
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];
const argv = process.argv.slice(2);
const CHROME =
  argv[argv.indexOf('--chrome') + 1] ||
  process.env.CHROME_PATH ||
  ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser']
    .find((c) => fs.existsSync(c));
const PORT = 9411;
const CDP_PORT = 9412;
const AXE_PATH = path.resolve('node_modules/axe-core/axe.min.js');

if (!fs.existsSync(DIST)) {
  console.error('a11y: run `npm run build` first (dist/ missing)');
  process.exit(2);
}
if (!CHROME) {
  console.error('a11y: no Chrome/Chromium found (set CHROME_PATH or --chrome)');
  process.exit(2);
}
if (!fs.existsSync(AXE_PATH)) {
  console.error('a11y: axe-core missing (`npm i -D axe-core`)');
  process.exit(2);
}
if (!fs.existsSync(path.join(DIST, 'index.html'))) {
  console.error('a11y: dist/food-rescue-frontend/browser/index.html missing');
  process.exit(2);
}

const MIME = {
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.map': 'application/json',
};

const mimeOf = (file) => MIME[path.extname(file)] || 'application/octet-stream';
const server = http
  .createServer((q, r) => {
    // /__axe.min.js serves the scanner into the SPA origin (no CORS dance).
    if (q.url.startsWith('/__axe.min.js')) {
      r.setHeader('content-type', MIME['.js']);
      r.end(fs.readFileSync(AXE_PATH));
      return;
    }
    if (q.url.startsWith('/__run-a11y.js')) {
      r.setHeader('content-type', MIME['.js']);
      r.end(runnerSrc);
      return;
    }
    let f = path.join(DIST, decodeURI(q.url.split('?')[0]));
    try {
      if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(DIST, 'index.html');
      r.setHeader('content-type', mimeOf(f));
      r.end(fs.readFileSync(f));
    } catch (e) {
      r.statusCode = 500;
      r.end(String(e));
    }
  })
  .listen(PORT);

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'fr-a11y-'));
const chrome = spawn(
  CHROME,
  [
    '--headless=new',
    `--user-data-dir=${profile}`,
    `--remote-debugging-port=${CDP_PORT}`,
    '--no-sandbox',
    '--disable-gpu',
    '--disable-dev-shm-usage',
    '--disable-extensions',
    'about:blank',
  ],
  { stdio: 'ignore' },
);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const cleanup = (code) => {
  chrome.kill('SIGKILL');
  server.close();
  fs.rmSync(profile, { recursive: true, force: true });
  process.exit(code);
};

let target;
for (let i = 0; i < 60 && !target; i++) {
  await sleep(500);
  try {
    const list = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json`)).json();
    target = list.find((t) => t.type === 'page');
  } catch {
    /* not up yet */
  }
}
if (!target) {
  console.error('a11y: headless Chrome CDP endpoint never came up');
  cleanup(2);
}

const ws = new WS(target.webSocketDebuggerUrl);
await new Promise((res, rej) => {
  ws.onopen = res;
  ws.onerror = rej;
});
let msgId = 0;
const pending = new Map();
ws.onmessage = (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) {
    pending.get(m.id)(m.result);
    pending.delete(m.id);
  }
};
const send = (method, params = {}) =>
  new Promise((r) => {
    const i = ++msgId;
    pending.set(i, r);
    ws.send(JSON.stringify({ id: i, method, params }));
  });
const ev = async (expression, awaitPromise = false) => {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise });
  if (r && r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300));
  return r && r.result ? r.result.value : undefined;
};
await send('Page.enable');

const inject = (src) =>
  `(new Promise(function(res,rej){var s=document.createElement("script");s.src="${src}";s.onload=res;s.onerror=rej;document.head.appendChild(s);}))`;
const runnerSrc = `window.__A11Y = function () {
  return axe.run(document, { runOnly: { type: 'tag', values: ${JSON.stringify(TAGS)} } })
    .then(function (v) {
      return JSON.stringify(
        v.violations.map(function (x) {
          return {
            id: x.id,
            impact: x.impact,
            n: x.nodes.length,
            targets: x.nodes.slice(0, 4).map(function (n) {
              return n.target;
            }),
          };
        }),
      );
    });
};
`;

let failures = 0;
for (const route of ROUTES) {
  await send('Page.navigate', { url: `http://127.0.0.1:${PORT}${route}` });
  await sleep(1800); // let Angular boot and render
  await ev(inject('/__axe.min.js'), true);
  await ev(inject('/__run-a11y.js'), true);
  const violations = JSON.parse(await ev('window.__A11Y()', true));
  if (violations.length === 0) {
    console.log(`PASS ${route}`);
  } else {
    failures += violations.length;
    console.log(`FAIL ${route}`);
    for (const v of violations) console.log(`  [${v.impact}] ${v.id} x${v.n} ${JSON.stringify(v.targets)}`);
  }
}
ws.close();
console.log(failures === 0 ? 'a11y: all routes clean (WCAG 2.2 AA tag set)' : `a11y: ${failures} violation group(s) found`);
cleanup(failures === 0 ? 0 : 1);
