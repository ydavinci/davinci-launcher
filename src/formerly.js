/**
 * Up to version 1.1.1 this app was called Davinci Launcher. Windows keeps app
 * data under the app's name, so the first start under the new name takes the
 * old folder over: library, play time, covers, save backups and settings.
 */
const fs = require('fs');
const path = require('path');

const OLD_FOLDER = 'Davinci Launcher (Claude)';
const OLD_ID = 'com.davinci.launcher.claude'; // its "Start with Windows" entry has this name

/** Chromium holds this file open for as long as the app runs. */
function isRunning(dir) {
  try {
    fs.closeSync(fs.openSync(path.join(dir, 'lockfile'), 'r+'));
    return false;
  } catch (e) {
    return e.code !== 'ENOENT';
  }
}

/**
 * @param {string} to this app's data folder
 * @returns 'moved', 'none' (nothing to do) or 'running' (the old app has to be closed first)
 */
function takeOver(to) {
  const from = path.join(path.dirname(to), OLD_FOLDER);
  if (fs.existsSync(path.join(to, 'library.json')) || !fs.existsSync(path.join(from, 'library.json'))) return 'none';
  if (isRunning(from)) return 'running';
  fs.mkdirSync(to, { recursive: true });
  // The library goes last: if anything interrupts this, the next start carries on.
  const names = fs.readdirSync(from).filter((n) => n !== 'library.json' && n !== 'lockfile');
  for (const n of [...names, 'library.json']) {
    if (!fs.existsSync(path.join(to, n))) fs.renameSync(path.join(from, n), path.join(to, n));
  }
  try {
    fs.rmdirSync(from); // only works when nothing is left in it
  } catch {
    /* something stayed behind, leave it alone */
  }
  return 'moved';
}

module.exports = { takeOver, OLD_ID, OLD_FOLDER };
