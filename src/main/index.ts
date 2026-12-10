import { app, BrowserWindow, ipcMain } from 'electron'
import { IpcChannel } from '@shared/ipc'
import { ServerHost } from './server-host'
import { installReleaseMenu } from './menu'
import { createMainWindow, isDevServer } from './window'

const server = new ServerHost()

ipcMain.on(IpcChannel.ServerConnect, (event) => server.connect(event.sender))

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    const [win] = BrowserWindow.getAllWindows()
    if (win) {
      if (win.isMinimized()) win.restore()
      win.focus()
    }
  })

  app.whenReady().then(() => {
    if (!isDevServer()) installReleaseMenu()
    server.start()
    createMainWindow()

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createMainWindow()
    })
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })

  app.on('before-quit', () => server.stop())
}
