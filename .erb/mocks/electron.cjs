// info electron mock for Jest — 避免主进程测试中加载原生模块
module.exports = {
  app: {
    getVersion: () => '0.0.0-test',
    getPath: () => '/tmp',
    setPath: () => {},
    getName: () => 'yuan-platform',
    isReady: () => true,
    on: () => {},
    whenReady: () => Promise.resolve(),
  },
  BrowserWindow: {
    getAllWindows: () => [],
    getFocusedWindow: () => null,
  },
  ipcMain: {
    on: () => {},
    handle: () => {},
  },
  ipcRenderer: {
    on: () => {},
    send: () => {},
    invoke: () => Promise.resolve(),
  },
  shell: {
    openPath: () => Promise.resolve(),
    openExternal: () => Promise.resolve(),
    showItemInFolder: () => {},
    trashItem: () => Promise.resolve(),
  },
  dialog: {
    showOpenDialog: () => Promise.resolve({ canceled: true, filePaths: [] }),
    showSaveDialog: () => Promise.resolve({ canceled: true, filePath: '' }),
  },
  nativeTheme: {
    shouldUseDarkColors: false,
    themeSource: 'system',
  },
};