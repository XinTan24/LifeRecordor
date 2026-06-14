'use strict';

const { app, BrowserWindow, session } = require('electron');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const http = require('node:http');
const path = require('node:path');

const APP_ROOT = path.resolve(__dirname, '..');

let mainWindow = null;
let staticServer = null;
let staticOrigin = '';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.md': 'text/markdown; charset=utf-8'
};

function getMimeType(filePath) {
  return MIME_TYPES[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
}

function safeResolvePath(urlPathname) {
  const normalized = decodeURIComponent(urlPathname.split('?')[0]);
  const relativePath = normalized === '/' ? '/index.html' : normalized;
  const filePath = path.normalize(path.join(APP_ROOT, relativePath));
  if (!filePath.startsWith(APP_ROOT)) return null;
  return filePath;
}

async function sendFile(res, filePath) {
  try {
    let finalPath = filePath;
    const stat = await fsp.stat(finalPath);
    if (stat.isDirectory()) finalPath = path.join(finalPath, 'index.html');
    const data = await fsp.readFile(finalPath);
    res.writeHead(200, {
      'Content-Type': getMimeType(finalPath),
      'Cache-Control': 'no-cache'
    });
    res.end(data);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
  }
}

async function createStaticServer() {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const filePath = safeResolvePath(req.url || '/');
      if (!filePath) {
        res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Forbidden');
        return;
      }
      sendFile(res, filePath);
    });

    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({
        server,
        origin: `http://127.0.0.1:${addr.port}`
      });
    });
  });
}

function configurePermissions() {
  session.defaultSession.setPermissionCheckHandler((webContents, permission, requestingOrigin) => {
    if (permission !== 'fileSystem') return false;
    return requestingOrigin === staticOrigin;
  });

  session.defaultSession.setPermissionRequestHandler((webContents, permission, callback, details) => {
    if (permission === 'fileSystem' && details.requestingOrigin === staticOrigin) {
      callback(true);
      return;
    }
    callback(false);
  });
}

async function createWindow() {
  const serverInfo = await createStaticServer();
  staticServer = serverInfo.server;
  staticOrigin = serverInfo.origin;

  configurePermissions();

  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1200,
    minHeight: 760,
    autoHideMenuBar: true,
    backgroundColor: '#050818',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });

  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith(staticOrigin)) event.preventDefault();
  });

  await mainWindow.loadURL(`${staticOrigin}/index.html`);
}

app.whenReady().then(createWindow);

app.on('window-all-closed', () => {
  if (staticServer) staticServer.close();
  if (process.platform !== 'darwin') app.quit();
});

app.on('activate', async () => {
  if (BrowserWindow.getAllWindows().length === 0) await createWindow();
});
