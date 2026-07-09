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

export type ContextMenuOpenProjectOrderRequest = {
  projectId: number;
  order?: string;
  title?: string;
};

type ContextMenuOpenProjectOrderProps = LogicFuncProps<
  void,
  ContextMenuOpenProjectOrderRequest
>;

export default async function (requestData: ContextMenuOpenProjectOrderProps) {
  const {
    requestBody: {
      body: { projectId, order, title },
    },
  } = requestData;

  // info 根据项目id查询详情
  const detail = await BasicsProject.get(projectId);

  if (detail) {
    // info 拿取配置
    const controlConfig = ProjectControlModel.query();

    // info 未传入指令 仅做窗口新增
    if (!order) {
      if (controlConfig.terminalOpenType === TerminalOpenKeys.TerminalIntegrationStart) {
        openTerminalIntegrationWin({
          projectId: detail.id,
          projectName: detail.projectName,
          path: detail.projectLocalPath,
          autoExec: false,
        });

        return 'success';
      }

      WindowClass.mainWindow?.webContents.send(IpcMainKey.windowTerminalOrder, [
        {
          projectId: detail.id,
          projectName: detail.projectName,
          projectPath: detail.projectLocalPath,
          autoExec: false,
        },
      ]);

      return 'success';
    }
    // info 进行系统窗口调用
    if (controlConfig.terminalOpenType === TerminalOpenKeys.SystemStart) {
      // info 进行数据埋点
      ProjectEventTrack.add({
        projectId: detail.id,
        actionType: EventTrackActionTypes.SystemRunOrder,
        order,
      });

      // info 进行指令运行
      openProjectOrder(detail.projectLocalPath, order);
      return 'success';
    } else if (
      controlConfig.terminalOpenType === TerminalOpenKeys.InsideStart
    ) {
      // info 进行数据埋点
      ProjectEventTrack.add({
        projectId: detail.id,
        actionType: EventTrackActionTypes.InsideRunOrder,
        order,
      });

      WindowClass.mainWindow?.webContents.send(IpcMainKey.windowTerminalOrder, [
        {
          projectId: detail.id,
          projectName: detail.projectName + (title ? ` | ${title}` : ''),
          order,
          projectPath: detail.projectLocalPath,
          autoExec: true,
        },
      ]);

      return 'success';
    } else if (
      controlConfig.terminalOpenType === TerminalOpenKeys.TerminalIntegrationStart
    ) {
      // info 进行数据埋点
      ProjectEventTrack.add({
        projectId: detail.id,
        actionType: EventTrackActionTypes.InsideRunOrder,
        order,
      });

      openTerminalIntegrationWin({
        projectId: detail.id,
        projectName: detail.projectName,
        path: detail.projectLocalPath,
        order,
        title,
        autoExec: true,
      });

      return 'success';
    }
    throw '未查询到终端配置';
  } else {
    throw '未查询到详细项目';
  }
}
