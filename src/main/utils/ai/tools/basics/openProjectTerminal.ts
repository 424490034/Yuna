import * as z from 'zod';
import { BasicsProject } from '../../../nodeServer/store/project/basicsProject';
import { ProjectControlModel } from '../../../nodeServer/store/project/control';
import { TerminalOpenKeys } from '../../../nodeServer/types/project/controlType/terminalOpenTypes';
import { openProjectOrder } from '../../../nodeServer/utils/project/basicsOpenOrders/cmd';
import WindowClass from '../../../nodeServer/mainWindow';
import { IpcMainKey } from '../../../../consts';
import { ProjectEventTrack } from '../../../nodeServer/store/eventTrack/project';
import { EventTrackActionTypes } from '../../../nodeServer/types/eventTrack/projectEventTrack';
import type { AnyAgentTool } from '../_shared/toolTypes';

// info openProjectTerminal 工具参数定义
const parameters = z.object({
  projectId: z.number().describe('目标项目的唯一 ID，用于查找项目路径和配置'),
  order: z.string().describe('要在终端中执行的指令。如果不提供，则仅打开终端而不执行任何命令').optional(),
  title: z.string().describe('终端选项卡的标题（仅在使用内置终端时有效），用于区分不同的终端会话').optional(),
});

// info openProjectTerminal 工具参数类型
type OpenProjectTerminalParams = {
  projectId: number;
  order?: string;
  title?: string;
};

// info 打开项目终端工具：根据项目 ID 打开专用终端窗口
export const openProjectTerminal: AnyAgentTool<OpenProjectTerminalParams> = {
  name: 'openProjectTerminal',
  description:
    '根据给定的项目 ID 打开项目专用的终端窗口。这是集成开发环境 (IDE) 的核心功能之一，能够智能适配用户的终端偏好（系统独立终端或 IDE 内置终端）。功能包括：1. **上下文感知**：自动定位到项目的根目录；2. **命令注入**：可选地在终端启动后自动执行特定命令（如 `npm start`, `git status`）；3. **多终端管理**：支持为内置终端设置标题，方便区分不同的任务（如 "Build", "Server"）。适用于启动项目服务、运行测试或打开专用的开发环境。',
  parameters,
  execute: async (params: OpenProjectTerminalParams) => {
    const { projectId, order, title } = params;

    try {
      // info 终端窗口模块会静态引用 main（PreloadPath）；按需加载避免工具模块把主入口带入单测依赖图
      const { openTerminalIntegrationWin } = await import(
        '../../../routerWin/terminalIntegration/win'
      );
      const detail = await BasicsProject.get(projectId);
      if (!detail) {
        return `未找到ID为 ${projectId} 的项目`;
      }

      const controlConfig = ProjectControlModel.query();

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

        WindowClass.mainWindow?.webContents.send(
          IpcMainKey.windowTerminalOrder,
          [
            {
              projectId: detail.id,
              projectName: detail.projectName,
              projectPath: detail.projectLocalPath,
              autoExec: false,
            },
          ],
        );
        return 'success';
      }
      if (controlConfig.terminalOpenType === TerminalOpenKeys.SystemStart) {
        ProjectEventTrack.add({
          projectId: detail.id,
          actionType: EventTrackActionTypes.SystemRunOrder,
          order,
        });

        openProjectOrder(detail.projectLocalPath, order);
        return 'success';
      } else if (
        controlConfig.terminalOpenType === TerminalOpenKeys.InsideStart
      ) {
        ProjectEventTrack.add({
          projectId: detail.id,
          actionType: EventTrackActionTypes.InsideRunOrder,
          order,
        });

        WindowClass.mainWindow?.webContents.send(
          IpcMainKey.windowTerminalOrder,
          [
            {
              projectId: detail.id,
              projectName: detail.projectName + (title ? ` | ${title}` : ''),
              order,
              projectPath: detail.projectLocalPath,
              autoExec: true,
            },
          ],
        );

        return 'success';
      } else if (
        controlConfig.terminalOpenType === TerminalOpenKeys.TerminalIntegrationStart
      ) {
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
      return '未查询到终端配置';
    } catch (error) {
      return `操作失败: ${String(error)}`;
    }
  },
};
