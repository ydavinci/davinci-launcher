/**
 * Playtime tracking.
 *
 * A session is "running" while the process we spawned is alive OR any process
 * whose executable lives inside the game's folder is alive. That second check
 * catches games that start through a small launcher which exits right away.
 */
const { EventEmitter } = require('events');
const { execFile } = require('child_process');
const path = require('path');

const POLL_MS = 8000;
const PENDING_MS = 5 * 60 * 1000;
const GRACE_MISSES = 3; // ~24 s with nothing running before a session ends

function listProcessPaths() {
  return new Promise((resolve) => {
    execFile(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        'Get-CimInstance Win32_Process -Property ExecutablePath | ForEach-Object { $_.ExecutablePath }',
      ],
      { windowsHide: true, maxBuffer: 16 * 1024 * 1024, timeout: 15000 },
      (err, stdout) => {
        if (err) return resolve(null); // unknown – don't end sessions on a failed poll
        resolve(
          stdout
            .split(/\r?\n/)
            .map((s) => s.trim().toLowerCase())
            .filter(Boolean)
        );
      }
    );
  });
}

const dirKey = (d) => path.resolve(d).toLowerCase().replace(/\\?$/, '\\');

class Tracker extends EventEmitter {
  constructor() {
    super();
    this.sessions = new Map();
    this.timer = null;
    this.polling = false;
  }

  isRunning(id) {
    return this.sessions.has(id);
  }

  /** Sessions whose game is up: id -> start time. */
  running() {
    const out = {};
    for (const [id, s] of this.sessions) if (!s.pending) out[id] = s.start;
    return out;
  }

  /** Launched through another client, game process not seen yet. */
  pending() {
    return [...this.sessions.values()].filter((s) => s.pending).map((s) => s.id);
  }

  /** @param wait the game is started by Steam: time counts from its first process */
  start(id, folders, child, wait = false) {
    const s = {
      id,
      folders: folders.filter(Boolean).map(dirKey),
      start: Date.now(),
      lastSeen: Date.now(),
      childAlive: !!child,
      misses: 0,
      pending: wait,
    };
    this.sessions.set(id, s);
    if (child) {
      child.once('exit', () => {
        s.lastSeen = Date.now();
        s.childAlive = false;
        setTimeout(() => this.poll(), 2000);
      });
    }
    if (!this.timer) this.timer = setInterval(() => this.poll(), POLL_MS);
    this.emit('change');
  }

  async poll() {
    if (this.polling || !this.sessions.size) return;
    this.polling = true;
    try {
      const procs = await listProcessPaths();
      const now = Date.now();
      for (const s of [...this.sessions.values()]) {
        const alive = s.childAlive || (procs && procs.some((p) => s.folders.some((f) => p.startsWith(f))));
        if (alive) {
          if (s.pending) {
            s.pending = false;
            s.start = now;
            this.emit('change');
          }
          s.lastSeen = now;
          s.misses = 0;
        } else if (procs && s.pending) {
          // Steam may be updating or syncing first; give up quietly after a while.
          if (now - s.start > PENDING_MS) {
            this.sessions.delete(s.id);
            this.emit('change');
          }
        } else if (procs) {
          s.misses++;
          if (s.misses >= GRACE_MISSES) this.end(s);
        }
      }
      if (!this.sessions.size && this.timer) {
        clearInterval(this.timer);
        this.timer = null;
      }
    } finally {
      this.polling = false;
    }
  }

  end(s) {
    if (!this.sessions.delete(s.id)) return;
    const seconds = Math.max(0, Math.round((s.lastSeen - s.start) / 1000));
    if (!s.pending) this.emit('ended', s.id, seconds, s.start);
    if (!this.sessions.size && this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.emit('change');
  }

  /** Called on quit: count time up to now for anything still running. */
  finalizeAll() {
    for (const s of [...this.sessions.values()]) {
      s.lastSeen = Date.now();
      this.end(s);
    }
  }
}

module.exports = Tracker;
