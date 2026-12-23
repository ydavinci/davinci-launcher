const fs = require('fs');
const path = require('path');

/** Tiny JSON store with debounced, atomic writes. */
class Store {
  constructor(file, defaults) {
    this.file = file;
    this.data = structuredClone(defaults);
    this.timer = null;
    this.load(defaults);
  }

  load(defaults) {
    try {
      const parsed = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      this.data = {
        ...structuredClone(defaults),
        ...parsed,
        settings: { ...defaults.settings, ...(parsed.settings || {}) },
      };
    } catch (e) {
      if (e.code !== 'ENOENT') {
        // Keep the unreadable file around instead of silently overwriting it.
        try {
          fs.copyFileSync(this.file, `${this.file}.corrupt-${Date.now()}`);
        } catch {
          /* ignore */
        }
      }
    }
  }

  save() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), 300);
  }

  flush() {
    clearTimeout(this.timer);
    this.timer = null;
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2));
    fs.renameSync(tmp, this.file);
  }
}

module.exports = Store;
