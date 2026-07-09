import * as z from 'zod';
import { shell } from 'electron';
import type { AnyAgentTool } from '../_shared/toolTypes';

// info openPath 工具参数定义
const parameters = z.object({
  path: z.string().describe('要打开的文件或目录的绝对路径'),
});

// info openPath 工具参数类型
type OpenPathParams = {
  path: string;
};

// info 打开路径工具：使用系统默认应用程序打开文件或目录
export const openPath: AnyAgentTool<OpenPathParams> = {
  name: 'openPath',
  description:
    '已有文件路径时优先使用该工具,使用系统默认应用程序打开指定的文件或目录。相当于在文件资源管理器中双击该文件。所有需要打开文件都使用该工具',
  parameters,
  execute: async (params: OpenPathParams) => {
    const { path } = params;

    try {
      const errorMessage = await shell.openPath(path);
      if (errorMessage) {
        return `打开失败: ${errorMessage}`;
      }
      return `成功打开: ${path}`;
    } catch (error) {
      if (error instanceof Error) {
        return `打开失败: ${error.message}`;
      }
      return `打开失败: ${String(error)}`;
    }
  },
};
