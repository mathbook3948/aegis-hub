import { join } from 'node:path'
import { app, BrowserWindow, nativeTheme, shell } from 'electron'

export const isDevServer = () => Boolean(process.env['ELECTRON_RENDERER_URL'])

const sidebarColor = () => (nativeTheme.shouldUseDarkColors ? '#18181b' : '#fafafa')

export function createMainWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1200,
    height: 800,
    show: false,
    title: 'Aegis Hub',
    backgroundColor: sidebarColor(),
    ...(process.platform === 'darwin'
      ? { titleBarStyle: 'hiddenInset' as const, trafficLightPosition: { x: 16, y: 18 } }
      : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      devTools: isDevServer()
    }
  })

  const repaint = () => win.setBackgroundColor(sidebarColor())
  nativeTheme.on('updated', repaint)
  win.once('closed', () => nativeTheme.off('updated', repaint))

  if (!app.commandLine.hasSwitch('hidden-window')) win.once('ready-to-show', () => win.show())

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })

  if (process.env['ELECTRON_RENDERER_URL']) {
    void win.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    void win.loadFile(join(__dirname, '../renderer/index.html'))
  }

  return win
}
