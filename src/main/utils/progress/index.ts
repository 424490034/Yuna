import MainWindow from '../nodeServer/mainWindow';

export function stopBrowserWindowProgress() {
  const mainWindow = MainWindow.getMainWindow();
  if (!mainWindow) {
    return;
  }
  mainWindow.setProgressBar(0);
}

export function updateBrowserWindowProgress(progress: number) {
  const mainWindow = MainWindow.getMainWindow();
  if (!mainWindow) {
    return;
  }
  mainWindow.setProgressBar(progress >= 100 ? 100 : progress);
}

export function startBrowserWindowProgress() {
  stopBrowserWindowProgress();
  const mainWindow = MainWindow.getMainWindow();
  if (!mainWindow) {
    return;
  }
  mainWindow.setProgressBar(0);
}
