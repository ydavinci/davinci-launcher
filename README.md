<div align="center">

<img src="docs/slop-icon.png" width="112" alt="">

# Slop Launcher

**One home for all your PC games, with or without a store.**

[![Build](https://github.com/ydavinci/slop-launcher/actions/workflows/build.yml/badge.svg)](https://github.com/ydavinci/slop-launcher/actions/workflows/build.yml)

[Download](https://github.com/ydavinci/slop-launcher/releases/latest) · [Features](#features) · [How it works](#how-it-works) · [Development](#development)

<img src="docs/slop-home.jpg" alt="The library: a large banner of the last played game above a grid of covers">

</div>

Slop Launcher is a Windows app for games that have no launcher of their own: DRM-free installs, GOG offline installers, indie builds, emulators. Pick the folder they are in and they appear with covers, play time, size and save backups. Games installed in Steam join them by themselves.

Everything is stored on your PC. There is no account.

## Install

1. Download `Slop-Launcher-Setup-<version>.exe` from the [latest release](https://github.com/ydavinci/slop-launcher/releases/latest).
2. Run it. The installer is not signed, so Windows may warn about an unknown publisher: choose **More info**, then **Run anyway**.
3. Press **+** next to **Folders** and pick the folder that contains your games. Steam games need no folder.

To update, quit the launcher from its tray icon and run the newer installer. Your library stays, and it also stays if you uninstall.

## Features

### Every game has its page

<img src="docs/slop-game.jpg" alt="A game's page with play time, screenshots and collections">

- **Play**, with your own start arguments or a different program if the launcher picked the wrong one
- **Play time**, sessions, last played and the real size on disk
- **Description, genres and screenshots** from the Steam store, also for games you own elsewhere
- **Save backups**: found automatically, backed up with one click and after every session. Restoring first keeps a copy of your current saves, so it can be undone
- **Delete** moves the game to the Recycle Bin. **Remove from library** only hides it and touches no files

### Steam included

- Installed Steam games show up from all of Steam's library folders
- They start through Steam, so overlay, cloud saves and achievements work
- Play time counted by Steam is taken over. With several accounts on the PC, choose whose time counts, or add them all up
- Uninstalling is handed to Steam

### See where your time went

<img src="docs/slop-stats.jpg" alt="Play time per day over a month">

Play time per week, month and year, your most played games, and a look back at the year:

<img src="docs/slop-review.jpg" alt="The year in review, opening with the covers of all games played">

Day by day history starts when you install the launcher, because Steam only knows totals.

### Make room

<img src="docs/slop-storage.jpg" alt="Storage per drive, with large games not played lately">

What games take up on each drive, and which large ones nobody has played for six months.

### Start a game from anywhere

<img src="docs/slop-quick.png" width="560" alt="The quick launch search with recently played games">

`Ctrl + Shift + Space` opens a small search over whatever you are doing. The launcher waits next to the clock, and can start with Windows.

### And more

- **Collections** for your own groups, and progress: want to play, in progress, finished. Filter by progress and genre
- **Your own look**: search for another cover or background under any name, or upload one
- **Moving covers**: rest the pointer on a game to see a short silent clip, or use your own GIF, WebP, MP4 or WebM
- **Liquid glass** that bends what is behind it, coloured by the game you are looking at. It follows Windows' animation setting and can be turned off

## Shortcuts

| Keys | What it does |
|---|---|
| `Ctrl + Shift + Space` | Quick launch, from anywhere (can be changed in Settings) |
| `Enter` / `Ctrl + Enter` | In quick launch: play / open the game's page |
| `Ctrl + F` | Search the library |
| `Esc` | Back, or close what is open |

## How it works

**Finding games.** Each subfolder of a library folder counts as one game. The launcher scores every program inside: it compares names, size and depth, and skips uninstallers, redistributables and crash handlers. Single games from anywhere can be added with **Add game**.

**Counting play time.** A session lasts as long as the started program runs, or any program from inside the game's folder. That also covers games that start through a small launcher of their own.

**Choosing covers.** The first match wins:

1. Your own image, uploaded or dropped on the cover
2. An image in the game's folder, named `cover`, `folder`, `poster`, `boxart` or similar
3. The Steam store: by number for Steam games, by name for others, and then only if the match is confident
4. [SteamGridDB](https://www.steamgriddb.com), if you add your free API key in Settings
5. A generated tile with the program's icon

**Change cover** lets you search and pick another one at any time. **Change background** does the same for the wide image behind a game's page: it finds Steam's artwork and screenshots, and SteamGridDB's backgrounds if you added a key. A background you chose stays when you change the cover.

**What goes online.** Looking up covers, backgrounds and details sends the game's name or Steam number to the Steam store, and to SteamGridDB if you added a key. Clips stream from Steam. Both can be turned off in Settings. Steam's own files are only read, never changed.

**Where data lives.** `%APPDATA%\Slop Launcher` holds `library.json`, covers, icons and save backups. Your SteamGridDB key is in `library.json` too, so leave it out when you share that file.

## Development

You need Windows and [Node.js](https://nodejs.org) 22 or newer.

```powershell
git clone https://github.com/ydavinci/slop-launcher.git
cd slop-launcher
npm ci
npm start
```

| Command | What it does |
|---|---|
| `npm start` | Runs the app from source. It shares its library with the installed app |
| `npm test` | Unit tests for scanning, Steam, sizes, saves and storage |
| `npm run dist` | Builds the installer into `dist\` |
| `npm run smoke` | Starts the built app once with test data and checks that it works |

It is plain JavaScript on Electron: no framework, no bundler, and nothing but Electron at runtime.

```mermaid
flowchart LR
  UI["Window<br>src/renderer"] <-->|preload.js| Main["main.js<br>library and settings"]
  Quick["Quick launch and tray<br>desktop.js"] <--> Main
  Main --> Scanner["scanner.js<br>finds games"]
  Main --> Steam["steam.js<br>reads Steam"]
  Main --> Tracker["tracker.js<br>play time"]
  Main --> Saves["saves.js<br>backups"]
  Main --> Online["covers.js, info.js<br>covers and details"]
  Main --> Store[("store.js<br>library.json")]
```

<details>
<summary><b>Files in the renderer</b></summary>

| File | Role |
|---|---|
| `app.js` | Library, game page, settings and dialogs |
| `insights.js` | Stats, year in review, storage, collections and screenshots |
| `quick.js` | The quick launch window |
| `glass.js` | Liquid glass: a displacement map per control, used as an SVG `backdrop-filter` |
| `ambient.js` | Background and accent colour, taken from the current game's artwork |
| `motion.js` | Updates the page in place, and holds springs and transitions |
| `preview.js` | Moving covers |

</details>

### Pipelines

| Workflow | Runs on | What it does |
|---|---|---|
| [Build](.github/workflows/build.yml) | Pushes to `main`, pull requests, or by hand | Tests, builds the installer, starts the packaged app once, and keeps the installer as a download for 14 days |
| [Release](.github/workflows/release.yml) | Version tags such as `v1.2.0` | Runs Build, then publishes the installer and its SHA-256 checksum as a release |

To publish a new version:

```powershell
npm version minor
git push --follow-tags
```

`npm version` raises the number in `package.json`, commits it and creates the matching tag. Use `patch` for fixes. A tag that does not match `package.json` stops the release.

## Credits

The typeface is [Inter](https://rsms.me/inter/), bundled under the [SIL Open Font License](src/renderer/fonts/Inter-LICENSE.txt). Game artwork in the screenshots belongs to its publishers, and the play times shown are made up. This project is not affiliated with Valve, Steam or SteamGridDB.
