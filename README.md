# electron-screen-recorder

`electron-screen-recorder` is a small Electron + React desktop app for recording a selected screen or window and saving the result as a `.webm` file anywhere on the local machine.

## What The App Does

- Lists available capture sources in a dropdown.
- Starts recording the selected source with `Start Recording`.
- Stops recording with `Stop Recording`.
- Opens a native save dialog after recording stops.
- Saves recordings to any user-selected location on disk.
- On macOS, checks Screen Recording permission and provides a button to open the relevant System Settings page.

## How It Works

### Architecture

- `src/main/main.ts`
  - Creates the Electron `BrowserWindow`.
  - Handles IPC for source enumeration, save dialog, and macOS permission checks.
  - Uses `session.setDisplayMediaRequestHandler(...)` to map the renderer's `getDisplayMedia()` request to the source chosen in the dropdown.
- `src/main/preload.ts`
  - Exposes a minimal `window.electron.capture` API to the renderer through `contextBridge`.
- `src/renderer/App.tsx`
  - Renders the UI.
  - Loads available sources.
  - Starts and stops `MediaRecorder`.
  - Sends the final video buffer to the main process for saving.

### Recording Flow

1. The renderer loads capture sources through `window.electron.capture.getSources()`.
2. The selected source id is sent to the main process through `capture:setSource`.
3. The renderer calls `navigator.mediaDevices.getDisplayMedia({ video: true, audio: false })`.
4. The main process intercepts that request and returns the source that matches the selected dropdown value.
5. `MediaRecorder` collects the stream into chunks.
6. When recording stops, the renderer converts the chunks into a `.webm` blob.
7. The blob is sent to the main process, which opens a native save dialog and writes the file to disk.

## Requirements

- Node.js 22.x
- npm 10.x or newer
- macOS is the primary tested target

## Setup

```bash
npm install
npm run package:mac
```

`npm run package:mac` prompts for the macOS target architecture, then builds only that version.

Then open the generated `.app` from `release/build/`.

On Apple Silicon, the main artifacts are:

- `release/build/mac-arm64/electron-screen-recorder.app`
- `release/build/electron-screen-recorder-4.6.0-arm64-mac.zip`

On Intel Macs, the output uses the corresponding x64 paths.

## macOS Screen Recording Permission

The packaged app is the recommended way to test Screen Recording on macOS because System Settings ties permission to the actual app bundle identity.

Use the packaged app generated for your machine architecture in `release/build/`.

If macOS denies access:

1. Launch the packaged app once.
2. Open `System Settings > Privacy & Security > Screen & System Audio Recording`.
3. Enable `electron-screen-recorder`.
4. Fully quit the app.
5. Launch it again.

The app also includes an `Open Screen Recording Settings` button that deep-links to the correct macOS settings pane.

## Development

If you want to run the app without packaging:

```bash
npm start
```

This starts the Electron main/preload webpack watcher, the renderer dev server, and the Electron app.

Security-related defaults:

- There are no hardcoded paths to a specific developer machine.
- All build and runtime paths are derived from Electron runtime paths or repo-relative paths.
- Development preload loading uses `.erb/dll/preload.bundle.dev.js`, which is produced by the main webpack build.
- The app uses `contextIsolation: true`, `nodeIntegration: false`, and `sandbox: true`.

## Commands

```bash
npm run package:mac
npm start
npm run lint
npm run build
npm test -- --runInBand --watchman=false
```

## Repository Layout

```text
src/main/       Electron main process and preload bridge
src/renderer/   React renderer UI
src/__tests__/  Jest tests
assets/         Icons and macOS entitlements
release/        Packaged app staging/output
```
