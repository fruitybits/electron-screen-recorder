/* eslint global-require: off, no-console: off, promise/always-return: off */

/**
 * This module executes inside of electron's main process. You can start
 * electron renderer process from here and communicate with the other processes
 * through IPC.
 *
 * When running `npm run build` or `npm run build:main`, this file is compiled to
 * `./src/main.js` using webpack. This gives us some performance wins.
 */
import path from 'path';
import {
  app,
  BrowserWindow,
  shell,
  ipcMain,
  dialog,
  desktopCapturer,
  session,
  systemPreferences,
} from 'electron';
import { writeFile } from 'fs/promises';
import log from 'electron-log';
import MenuBuilder from './menu';
import { resolveHtmlPath } from './util';

let mainWindow: BrowserWindow | null = null;
let selectedSourceId: string | null = null;

const isDebug =
  process.env.NODE_ENV === 'development' || process.env.DEBUG_PROD === 'true';

function captureLog(...args: unknown[]) {
  if (!isDebug) return;
  log.info('[capture]', ...args);
}

const getScreenPermissionStatus = () => {
  if (process.platform !== 'darwin') return 'granted';
  return systemPreferences.getMediaAccessStatus('screen');
};

ipcMain.handle('video:save', async (_event, videoBuffer: ArrayBuffer) => {
  if (!(videoBuffer instanceof ArrayBuffer)) {
    throw new TypeError('Expected ArrayBuffer for video save');
  }

  captureLog('video:save requested', { bytes: videoBuffer.byteLength });
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const { canceled, filePath } = await dialog.showSaveDialog({
    title: 'Save screen recording',
    defaultPath: path.join(
      app.getPath('videos'),
      `screen-capture-${timestamp}.webm`,
    ),
    buttonLabel: 'Save recording',
    filters: [{ name: 'WebM Video', extensions: ['webm'] }],
  });

  if (canceled || !filePath) return null;

  const data = Buffer.from(new Uint8Array(videoBuffer));
  await writeFile(filePath, data);
  captureLog('video saved', { filePath });
  return filePath;
});

ipcMain.handle('permissions:screenStatus', async () => {
  const status = getScreenPermissionStatus();
  captureLog('permissions:screenStatus', { status });
  return status;
});

ipcMain.handle('permissions:openScreenRecordingSettings', async () => {
  if (process.platform !== 'darwin') return;
  await shell.openExternal(
    'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture',
  );
});

ipcMain.handle('getSources', async () => {
  const permissionStatus = getScreenPermissionStatus();
  captureLog('getSources requested', {
    permissionStatus,
    platform: process.platform,
  });

  if (process.platform === 'darwin' && permissionStatus !== 'granted') {
    captureLog('getSources blocked by macOS screen permission', {
      permissionStatus,
    });
    return [];
  }

  try {
    const sources = await desktopCapturer.getSources({
      types: ['window', 'screen'],
      thumbnailSize: {
        height: 0,
        width: 0,
      },
      fetchWindowIcons: false,
    });
    const mappedSources = sources.map((s) => ({ id: s.id, name: s.name }));
    captureLog('getSources success', {
      count: mappedSources.length,
      sourceNames: mappedSources.map((source) => source.name),
    });
    return mappedSources;
  } catch (error) {
    captureLog('getSources failed', {
      error: error instanceof Error ? error.message : String(error),
      permissionStatus,
    });
    throw error;
  }
});

ipcMain.handle('capture:setSource', async (_event, sourceId: string | null) => {
  if (sourceId !== null && typeof sourceId !== 'string') {
    throw new TypeError('Expected string or null for capture source');
  }

  selectedSourceId = sourceId;
  captureLog('capture:setSource', { sourceId });
});

ipcMain.handle('getOperatingSystem', async () => {
  return process.platform;
});

if (process.env.NODE_ENV === 'production') {
  const sourceMapSupport = require('source-map-support');
  sourceMapSupport.install();
}

if (isDebug) {
  require('electron-debug').default();
}

const createWindow = async () => {
  if (isDebug) {
    captureLog('development mode: skipping devtools extension install');
  }

  const RESOURCES_PATH = app.isPackaged
    ? path.join(process.resourcesPath, 'assets')
    : path.join(__dirname, '../../assets');

  const getAssetPath = (...paths: string[]): string => {
    return path.join(RESOURCES_PATH, ...paths);
  };

  mainWindow = new BrowserWindow({
    show: false,
    width: 1024,
    height: 728,
    icon: getAssetPath('icon.png'),
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      preload: app.isPackaged
        ? path.join(__dirname, 'preload.js')
        : path.join(__dirname, '../../.erb/dll/preload.bundle.dev.js'),
    },
  });

  mainWindow.loadURL(resolveHtmlPath('index.html'));
  captureLog('window created', {
    isPackaged: app.isPackaged,
    preload: app.isPackaged
      ? path.join(__dirname, 'preload.js')
      : path.join(__dirname, '../../.erb/dll/preload.bundle.dev.js'),
  });

  mainWindow.on('ready-to-show', () => {
    if (!mainWindow) {
      throw new Error('"mainWindow" is not defined');
    }
    if (process.env.START_MINIMIZED) {
      mainWindow.minimize();
    } else {
      mainWindow.show();
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  const menuBuilder = new MenuBuilder(mainWindow);
  menuBuilder.buildMenu();

  // Open urls in the user's browser
  mainWindow.webContents.setWindowOpenHandler((edata) => {
    shell.openExternal(edata.url);
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event) => {
    event.preventDefault();
  });
};

/**
 * Add event listeners...
 */

app.on('window-all-closed', () => {
  // Respect the OSX convention of having the application in memory even
  // after all windows have been closed
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app
  .whenReady()
  .then(() => {
    captureLog('app ready', {
      appName: app.getName(),
      appPath: app.getAppPath(),
      exePath: app.getPath('exe'),
      platform: process.platform,
      screenPermissionStatus: getScreenPermissionStatus(),
    });
    /* eslint-disable promise/no-callback-in-promise */
    session.defaultSession.setDisplayMediaRequestHandler(
      async (_request, callback) => {
        try {
          const permissionStatus = getScreenPermissionStatus();
          captureLog('display media request received', {
            permissionStatus,
            selectedSourceId,
          });

          if (process.platform === 'darwin' && permissionStatus !== 'granted') {
            captureLog('display media request denied by macOS permission', {
              permissionStatus,
            });
            callback({});
            return;
          }

          const sources = await desktopCapturer.getSources({
            types: ['window', 'screen'],
            thumbnailSize: {
              height: 0,
              width: 0,
            },
            fetchWindowIcons: false,
          });
          const selectedSource =
            sources.find((source) => source.id === selectedSourceId) ??
            sources[0];

          if (!selectedSource) {
            captureLog('display media request has no source available');
            callback({});
            return;
          }

          captureLog('display media request granting source', {
            sourceId: selectedSource.id,
            sourceName: selectedSource.name,
          });
          callback({
            audio: false,
            video: selectedSource,
          });
        } catch (error) {
          captureLog('display media request failed', {
            error: error instanceof Error ? error.message : String(error),
          });
          callback({});
        }
      },
    );
    /* eslint-enable promise/no-callback-in-promise */

    createWindow();
    app.on('activate', () => {
      // On macOS it's common to re-create a window in the app when the
      // dock icon is clicked and there are no other windows open.
      if (mainWindow === null) createWindow();
    });
  })
  .catch(console.log);
