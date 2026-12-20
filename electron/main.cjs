const { app, BrowserWindow, Menu, protocol, shell } = require('electron');
const fs = require('fs');
const path = require('path');

const SCHEME = 'app';
const HOST = 'liquid-studio';
const DIST_DIR = path.join(__dirname, '..', 'dist');
const IS_SMOKE_TEST = process.argv.includes('--smoke-test');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
};

// Privileged secure custom scheme so WebCodecs (MP4 H.264 + AAC), WebGL2, AudioContext & localStorage work natively
protocol.registerSchemesAsPrivileged([
  {
    scheme: SCHEME,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
]);

function registerAppProtocol() {
  protocol.handle(SCHEME, (request) => {
    try {
      const reqUrl = new URL(request.url);
      let relPath = decodeURIComponent(reqUrl.pathname || '/');
      if (relPath === '/' || relPath === '') relPath = '/index.html';

      const normalized = path.normalize(relPath).replace(/^(\.\.[/\\])+/, '');
      let filePath = path.join(DIST_DIR, normalized);

      if (!filePath.startsWith(DIST_DIR) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        filePath = path.join(DIST_DIR, 'index.html');
      }

      const ext = path.extname(filePath).toLowerCase();
      const mime = MIME_TYPES[ext] || 'application/octet-stream';
      const data = fs.readFileSync(filePath);

      return new Response(data, {
        status: 200,
        headers: {
          'Content-Type': mime,
          'Cache-Control': 'no-cache',
        },
      });
    } catch (err) {
      return new Response(`Internal error: ${err.message}`, { status: 500 });
    }
  });
}

function createMainWindow() {
  const iconPath = path.join(__dirname, '..', 'build', 'icon.png');
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 680,
    title: 'Liquid Studio',
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    backgroundColor: '#0c0d10',
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
    },
  });

  Menu.setApplicationMenu(null);

  win.once('ready-to-show', () => {
    if (!IS_SMOKE_TEST) {
      win.show();
    }
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  if (IS_SMOKE_TEST) {
    const errors = [];
    win.webContents.on('console-message', (event) => {
      if (event.level === 'error') errors.push(event.message);
    });
    win.webContents.on('render-process-gone', (_e, details) => {
      console.error('RENDER_CRASH', JSON.stringify(details));
      app.exit(1);
    });
    win.webContents.once('did-finish-load', async () => {
      setTimeout(async () => {
        try {
          const result = await win.webContents.executeJavaScript(`(() => {
            const shell = !!document.querySelector('.app-shell');
            const pages = !!document.querySelector('.pages-bar');
            const tabs = !!document.querySelector('.inspector-tabs');
            const canvas = document.querySelector('canvas.stage-canvas');
            const webglErr = document.body.innerText.includes('WebGL2 Error');
            return {
              ok: shell && pages && tabs && !!canvas && !webglErr && window.isSecureContext,
              shell,
              pages,
              tabs,
              canvasW: canvas ? canvas.width : 0,
              canvasH: canvas ? canvas.height : 0,
              webglErr,
              isSecureContext: window.isSecureContext,
              hasVideoEncoder: typeof VideoEncoder !== 'undefined',
              hasAudioEncoder: typeof AudioEncoder !== 'undefined',
              origin: window.location.origin
            };
          })()`);
          console.log('SMOKE_RESULT=' + JSON.stringify({ ...result, consoleErrors: errors }));
          app.exit(result.ok && errors.length === 0 ? 0 : 1);
        } catch (err) {
          console.error('SMOKE_ERROR', err);
          app.exit(1);
        }
      }, 1500);
    });
  }

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    win.loadURL(devUrl);
  } else {
    win.loadURL(`${SCHEME}://${HOST}/index.html`);
  }
}

// Allow high-FPS WebGL2 rendering
app.commandLine.appendSwitch('ignore-gpu-blocklist');

app.whenReady().then(() => {
  registerAppProtocol();
  createMainWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
