const fs = require('fs');
const os = require('os');
const path = require('path');

/** A temporary folder that is removed when the test ends. */
function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'davinci-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** Writes a file, given as text or as a size in bytes, and creates its folders. */
function put(file, content = '') {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, typeof content === 'number' ? Buffer.alloc(content) : content);
  return file;
}

module.exports = { tempDir, put };
