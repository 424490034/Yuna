import { IpcMainKey } from '../../consts/ipcRenderer';

export const registerYuanFullScreen = () => {
  window.electron?.ipcRenderer.sendMessage(IpcMainKey.MaxMainWindow);
};
