/**
 * Starts the packaged app once with its own empty data folder and a made-up
 * game, and checks that it finds the game and runs without errors.
 *
 *   npm run dist && npm run smoke
 */
const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { build } = require('../package.json');
const exe = path.join(__dirname, '..', 'dist', 'win-unpacked', `${build.productName}.exe`);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'davinci-smoke-'));
const data = path.join(tmp, 'data');
const games = path.join(tmp, 'games');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function until(what, fn, ms = 45000) {
  for (const end = Date.now() + ms; Date.now() < end; await wait(300)) {
    const v = await Promise.resolve().then(fn).catch(() => null);
    if (v) return v;
  }
  throw new Error(`Timed out waiting for ${what}`);
}

async function main() {
  fs.mkdirSync(path.join(games, 'Smoke Test'), { recursive: true });
  fs.writeFileSync(path.join(games, 'Smoke Test', 'smoketest.exe'), Buffer.alloc(2048));
  fs.mkdirSync(data);
  const settings = { libraryFolders: [games], steamGames: false, autoFetchCovers: false, hotkey: '' };
  fs.writeFileSync(path.join(data, 'library.json'), JSON.stringify({ settings, games: {} }));

  const child = spawn(exe, [`--user-data-dir=${data}`, '--remote-debugging-port=0'], { stdio: 'ignore' });
  child.on('error', (e) => console.error(e.message));
  try {
    const port = await until('the app to start', () => fs.readFileSync(path.join(data, 'DevToolsActivePort'), 'utf8').split('\n')[0]);
    const page = await until('the window', async () => {
      const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
      return list.find((p) => p.url.endsWith('/index.html'));
    });
    const ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => ((ws.onopen = resolve), (ws.onerror = reject)));
    const errors = [];
    const waiting = new Map();
    let n = 0;
    ws.onmessage = (m) => {
      const d = JSON.parse(m.data);
      if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text);
      waiting.get(d.id)?.(d.result);
    };
    const cmd = (method, params = {}) => new Promise((r) => (waiting.set(++n, r), ws.send(JSON.stringify({ id: n, method, params }))));
    const js = async (expression) => (await cmd('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result.value;
    await cmd('Runtime.enable'); // also reports errors from before we connected

    const found = await until('the game to be found', () => js(`S.packaged && S.games.length === 1 && document.body.innerText.includes(S.games[0].name) && S.games[0].name`));
    for (const view of ['stats', 'storage', 'all']) {
      await js(`showView('${view}')`);
      await wait(500);
    }
    if (errors.length) throw new Error(`Errors in the window:\n${errors.join('\n')}`);
    console.log(`Smoke test passed: the packaged app started and found "${found}".`);
  } finally {
    if (child.pid) spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    await wait(500);
    fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  }
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(`Smoke test failed: ${e.message}`);
    process.exit(1);
  }
);
