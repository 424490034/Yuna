import { IpcMainKey } from '../../../../../consts';
import WindowClass from '../../../mainWindow';
import { LogicFuncProps } from '../../../router';
import { ProjectEventTrack } from '../../../store/eventTrack/project';
import { BasicsProject } from '../../../store/project/basicsProject';
import { ProjectControlModel } from '../../../store/project/control';
import { EventTrackActionTypes } from '../../../types/eventTrack/projectEventTrack';
import { TerminalOpenKeys } from '../../../types/project/controlType/terminalOpenTypes';
import { openProjectOrder } from '../../../utils/project/basicsOpenOrders/cmd';
import { openTerminalIntegrationWin } from '../../../../routerWin/terminalIntegration/win';

export type OpenProjectOrderRequest = {
  projectId: number;
  order: string;
  title?: string;
};

type OpenProjectOrderProps = LogicFuncProps<void, OpenProjectOrderRequest>;

export default async function (requestData: OpenProjectOrderProps) {
  const {
    requestBody: {
      body: { projectId, order, title },
    },
  } = requestData;

  // info 根据项目id查询详情
  const detail = await BasicsProject.get(projectId);

  // info 拿取配置
  const controlConfig = ProjectControlModel.query();

  if (detail) {
    if (controlConfig?.terminalOpenType === TerminalOpenKeys.InsideStart) {
      // info 进行数据埋点
      await ProjectEventTrack.add({
        projectId: projectId,
        actionType: EventTrackActionTypes.InsideRunOrder,
      });

      WindowClass.mainWindow?.webContents.send(IpcMainKey.windowTerminalOrder, [
        {
          projectId,
          projectName: detail.projectName + (title ? ` | ${title}` : ''),
          order,
          projectPath: detail.projectLocalPath,
          autoExec: true,
        },
      ]);

      return 'success';
    }

    if (controlConfig?.terminalOpenType === TerminalOpenKeys.TerminalIntegrationStart) {
      // info 进行数据埋点
      await ProjectEventTrack.add({
        projectId: projectId,
        actionType: EventTrackActionTypes.InsideRunOrder,
      });

      openTerminalIntegrationWin({
        projectId,
        projectName: detail.projectName,
        path: detail.projectLocalPath,
        order,
        title,
        autoExec: true,
      });

      return 'success';
    }
    // info 进行数据埋点
    await ProjectEventTrack.add({
      projectId: detail.id,
      actionType: EventTrackActionTypes.SystemRunOrder,
      order,
    });

    // info 进行指令运行
    openProjectOrder(detail.projectLocalPath, order);

    return 'success';
  } else {
    throw '未查询到详细项目';
  }
}
