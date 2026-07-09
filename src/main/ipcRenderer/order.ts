import { BrowserWindow } from 'electron';
import { IpcMainKey } from '../consts';
import { ipcMainOn } from './ipcMain';
import { executeOrder } from '../utils/xlOrder';
import { ChildProcess } from 'child_process';
import { ExecOutput } from '../utils/xlOrder/execsh';
import { isStatFolder } from '../utils/node/utils';

function getListenCallback(mainWindow: BrowserWindow, listenId: string) {
  return (data: string, child?: ChildProcess | ExecOutput, isClose?: boolean) => {
    const childData = {
      pid: child && 'pid' in child ? child.pid : undefined,
    };

    return mainWindow.webContents.send(listenId, data, childData, isClose);
  };
}

type OrderStartRunData = {
  name: string; // 执行名称 项目名等
  order: string; // 指令
  projectPath: string; // 项目执行地址
  listenId?: string; // 监听的id
};

function orderStartRun(mainWindow: BrowserWindow, arg: OrderStartRunData) {
  const { name, order, projectPath, listenId = IpcMainKey.CodeListen } = arg;

  // info 检查拉取本地路径是否存在
  const isHave = isStatFolder(projectPath);

  const listenFunc = getListenCallback(mainWindow, listenId);
  if (!isHave) {
    listenFunc(
      '运行失败: 检测到本地路径并不存在,请检查!',
      {} as ChildProcess,
      true
    );
  } else {
    executeOrder(name, order, listenFunc, projectPath);
  }
}

// info 指令运行注册函数
export const registerOrderListen = (mainWindow: BrowserWindow) => {
  ipcMainOn(IpcMainKey.CodeRunStart, async (_, arg) => {
    return orderStartRun(mainWindow, arg);
  });
};
