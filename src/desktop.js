/** Everything outside the main window: tray icon, quick launch, shortcut, autostart. */
const { app, BrowserWindow, Tray, Menu, globalShortcut, nativeImage, screen } = require('electron');
const path = require('path');

const PRELOAD = path.join(__dirname, 'preload.js');

class Desktop {
  /** @param hooks { open(), recent() -> [{id,name}], launch(id) } */
  constructor(hooks) {
    this.hooks = hooks;
    this.tray = null;
    this.quick = null;
    this.hotkey = null;
  }

  createTray() {
    const img = nativeImage.createFromPath(path.join(__dirname, 'assets', 'tray.png'));
    img.addRepresentation({ scaleFactor: 2, buffer: nativeImage.createFromPath(path.join(__dirname, 'assets', 'tray@2x.png')).toPNG() });
    this.tray = new Tray(img);
    this.tray.setToolTip('Davinci Launcher');
    this.tray.on('click', () => this.hooks.open());
    this.tray.on('right-click', () => this.tray.popUpContextMenu(this.menu()));
  }

  menu() {
    const recent = this.hooks.recent();
    return Menu.buildFromTemplate([
      { label: 'Open Davinci', click: () => this.hooks.open() },
      { label: 'Quick launch', accelerator: this.hotkey || undefined, registerAccelerator: false, click: () => this.showQuick() },
      { type: 'separator' },
      ...recent.map((g) => ({ label: g.name.replace(/&/g, '&&'), click: () => this.hooks.launch(g.id) })),
      ...(recent.length ? [{ type: 'separator' }] : []),
      { label: 'Quit', click: () => app.quit() },
    ]);
  }

  /** @returns false when another program already owns the shortcut */
  setHotkey(accelerator) {
    if (this.hotkey) globalShortcut.unregister(this.hotkey);
    this.hotkey = null;
    if (!accelerator) return true;
    try {
      if (!globalShortcut.register(accelerator, () => this.toggleQuick())) return false;
    } catch {
      return false;
    }
    this.hotkey = accelerator;
    return true;
  }

  createQuick() {
    const w = new BrowserWindow({
      width: 680,
      height: 480,
      show: false,
      frame: false,
      transparent: true,
      resizable: false,
      maximizable: false,
      minimizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      title: 'Davinci quick launch',
      webPreferences: { preload: PRELOAD, contextIsolation: true, nodeIntegration: false, sandbox: true },
    });
    w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    w.webContents.on('will-navigate', (e) => e.preventDefault());
    w.on('blur', () => this.hideQuick());
    w.on('closed', () => (this.quick = null));
    w.loadFile(path.join(__dirname, 'renderer', 'quick.html'));
    this.quick = w;
    return w;
  }

  showQuick() {
    const w = this.quick || this.createQuick();
    const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
    const [cw, ch] = w.getSize();
    w.setPosition(Math.round(area.x + (area.width - cw) / 2), Math.round(area.y + Math.max(20, (area.height - ch) * 0.3)));
    const show = () => {
      w.show();
      w.focus();
      w.webContents.send('quick', true);
    };
    if (w.webContents.isLoading()) w.webContents.once('did-finish-load', show);
    else show();
  }

  hideQuick() {
    if (this.quick?.isVisible()) {
      this.quick.webContents.send('quick', false);
      this.quick.hide();
    }
  }

  toggleQuick() {
    if (this.quick?.isVisible()) this.hideQuick();
    else this.showQuick();
  }

  setAutostart(on) {
    if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: !!on, args: ['--hidden'] });
  }

  destroy() {
    globalShortcut.unregisterAll();
    this.tray?.destroy();
    this.quick?.destroy();
  }
}

module.exports = Desktop;
