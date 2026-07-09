import * as z from 'zod';
import os from 'os';
import {
  openCmdOrder,
  openProjectOrder,
} from '../../../nodeServer/utils/project/basicsOpenOrders/cmd';
import type { AnyAgentTool } from '../_shared/toolTypes';

// info openCmd 工具参数定义
const parameters = z.object({
  cwd: z.string().describe('CMD 窗口打开时的工作目录路径。如果不指定，则默认为用户主目录。').optional(),
  command: z.string().describe('CMD 窗口打开后要立即执行的命令。如果指定了此参数，窗口将在执行该命令后保持打开状态。如果不指定，则仅打开一个空白的 CMD 窗口。').optional(),
});

// info openCmd 工具参数类型
type OpenCmdParams = {
  cwd?: string;
  command?: string;
};

// info 打开 CMD 工具：打开 Windows 命令提示符窗口
export const openCmd: AnyAgentTool<OpenCmdParams> = {
  name: 'openCmd',
  description:
    '打开一个新的 Windows CMD (命令提示符) 窗口。这是一个用户界面交互工具，主要用于：1. **手动执行**：为用户提供一个已经定位到特定目录的终端，方便用户手动运行命令；2. **运行脚本**：启动需要用户交互或持续运行的脚本（如启动服务器），并将输出展示在独立窗口中；3. **环境准备**：为用户准备好命令行环境。可以选择指定初始工作目录和自动执行的命令。如果指定了自动执行的命令，窗口将在命令完成后保持打开状态。',
  parameters,
  execute: async (params: OpenCmdParams) => {
    const { cwd, command } = params;

    try {
      if (command) {
        openProjectOrder(cwd || os.homedir(), command);
        return `已在 ${cwd || '用户主目录'} 打开CMD并执行: ${command}`;
      } else {
        openCmdOrder(cwd);
        return `已打开CMD窗口${cwd ? ` (目录: ${cwd})` : ''}`;
      }
    } catch (error) {
      return `操作失败: ${String(error)}`;
    }
  },
};
