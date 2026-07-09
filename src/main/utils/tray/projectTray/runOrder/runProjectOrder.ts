import { BrowserWindow } from 'electron';
import { ProjectEventTrack } from '../../../nodeServer/store/eventTrack/project';
import { ProjectControlModel } from '../../../nodeServer/store/project/control';
import { EventTrackActionTypes } from '../../../nodeServer/types/eventTrack/projectEventTrack';
import { TerminalOpenKeys } from '../../../nodeServer/types/project/controlType/terminalOpenTypes';
import { openProjectOrder } from '../../../nodeServer/utils/project/basicsOpenOrders/cmd';
import { IpcMainKey } from '../../../../consts';
import { openTerminalIntegrationWin } from '../../../routerWin/terminalIntegration/win';

type RunProjectOrder = {
  order: string;
  title: string;
  orderPath: string;
  projectId: number;
  projectName: string;
  mainWindow: BrowserWindow;
};

export async function runProjectOrder({
  order,
  title,
  projectName,
  orderPath,
  projectId,
  mainWindow,
}: RunProjectOrder) {
  // info 拿取配置
  const controlConfig = ProjectControlModel.query();

  if (controlConfig?.terminalOpenType === TerminalOpenKeys.InsideStart) {
    // info 进行数据埋点
    await ProjectEventTrack.add({
      projectId: projectId,
      actionType: EventTrackActionTypes.InsideRunOrder,
    });

    mainWindow.webContents.send(IpcMainKey.windowTerminalOrder, [
      {
        projectId,
        projectName: projectName + (title ? ` | ${title}` : ''),
        order,
        projectPath: orderPath,
        autoExec: true,
      },
    ]);

    return;
  }

  if (controlConfig?.terminalOpenType === TerminalOpenKeys.TerminalIntegrationStart) {
    // info 进行数据埋点
    await ProjectEventTrack.add({
      projectId: projectId,
      actionType: EventTrackActionTypes.InsideRunOrder,
    });

    openTerminalIntegrationWin({
      projectId,
      projectName,
      path: orderPath,
      order,
      title,
      autoExec: true,
    });

    return;
  }

  if (controlConfig?.terminalOpenType === TerminalOpenKeys.SystemStart) {
    // info 进行数据埋点
    await ProjectEventTrack.add({
      projectId: projectId,
      actionType: EventTrackActionTypes.SystemRunOrder,
    });

    openProjectOrder(orderPath, order);
  }
}
