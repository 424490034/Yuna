import * as z from 'zod';
import type { AnyAgentTool } from '../_shared/toolTypes';
import { BasicsProject } from '../../../nodeServer/store/project/basicsProject';
import { openFileInFolder } from '../../../../ipcRenderer';
import { openVscodeOrder } from '../../../nodeServer/utils/project/basicsOpenOrders/vscode';
import { openIdeaOrder } from '../../../nodeServer/utils/project/basicsOpenOrders/idea';
import { openAndroid } from '../../../nodeServer/utils/project/basicsOpenOrders/androidStudio';
import { openCursorOrder } from '../../../nodeServer/utils/project/basicsOpenOrders/cursor';
import { openTraeOrder } from '../../../nodeServer/utils/project/basicsOpenOrders/trae';
import { openCmdOrder } from '../../../nodeServer/utils/project/basicsOpenOrders/cmd';
import { openPowerShellOrder } from '../../../nodeServer/utils/project/basicsOpenOrders/powerShell';
import { ProjectControlModel } from '../../../nodeServer/store/project/control';

/** 打开项目的应用程序类型 */
type OpenProjectAction =
  | 'vscode'
  | 'explorer'
  | 'cmd'
  | 'powershell'
  | 'idea'
  | 'android-studio'
  | 'cursor'
  | 'trae';

/** openProject 工具参数类型 */
type OpenProjectParams = {
  /** 要打开的项目的 ID */
  projectId: number;
  /** 用于打开项目的应用程序 */
  action: OpenProjectAction;
};

/** 工具参数定义 */
const parameters = z.object({
  projectId: z.number().describe('要打开的项目的 ID'),
  action: z
    .enum([
      'vscode',
      'explorer',
      'cmd',
      'powershell',
      'idea',
      'android-studio',
      'cursor',
      'trae',
    ])
    .describe('用于打开项目的应用程序'),
});

/**
 * 在指定的应用程序中打开项目工具
 * 支持 VSCode、资源管理器、终端等多种应用程序
 */
export const openProject: AnyAgentTool<OpenProjectParams> = {
  name: 'openProject',
  description:
    '在指定的应用程序（VSCode、资源管理器、终端等）中打开项目。调用完成后，AI 需要通知用户执行已完成。',
  parameters,
  execute: async (params) => {
    const { projectId, action } = params;

    try {
      const detail = await BasicsProject.get(projectId);
      if (!detail) {
        return 'Project not found.';
      }

      // 获取项目控制配置
      const controlConfig = ProjectControlModel.query();

      const path = detail.projectLocalPath;

      switch (action) {
        case 'vscode':
          openVscodeOrder(path);
          break;
        case 'explorer':
          await openFileInFolder(path.replaceAll('/', '\\'));
          break;
        case 'cmd':
          openCmdOrder(path);
          break;
        case 'powershell':
          openPowerShellOrder(path);
          break;
        case 'idea':
          if (!controlConfig) {
            return 'Project control config not found.';
          }

          if (!controlConfig.ideaPath) {
            return '请在项目配置中进行idea路径配置';
          }

          if (controlConfig.ideaPath) openIdeaOrder(controlConfig.ideaPath, path);
          break;
        case 'android-studio':
          if (!controlConfig) {
            return 'Project control config not found.';
          }

          if (!controlConfig.androidStudioPath) {
            return '请在项目配置中进行android studio路径配置';
          }

          openAndroid(controlConfig.androidStudioPath, path);
          break;
        case 'cursor':
          openCursorOrder(path);
          break;
        case 'trae':
          openTraeOrder(path);
          break;
        default:
          return `Unsupported action: ${action}`;
      }

      return `Project opened in ${action} successfully.`;
    } catch (error) {
      if (error instanceof Error) {
        return `Error opening project: ${error.message}`;
      }
      return `Error opening project: ${String(error)}`;
    }
  },
};
