import * as z from 'zod';
import { openPowerShellOrder } from '../../../nodeServer/utils/project/basicsOpenOrders/powerShell';
import type { AnyAgentTool } from '../_shared/toolTypes';

// info openPowerShell 工具参数定义
const parameters = z.object({
  cwd: z.string().describe('PowerShell 窗口打开时的工作目录路径。如果不指定，将使用默认路径。').optional(),
});

// info openPowerShell 工具参数类型
type OpenPowerShellParams = {
  cwd?: string;
};

// info 打开 PowerShell 工具：打开 Windows PowerShell 窗口
export const openPowerShell: AnyAgentTool<OpenPowerShellParams> = {
  name: 'openPowerShell',
  description:
    '打开一个新的 Windows PowerShell 窗口。与 CMD 类似，但提供了更强大的 PowerShell 环境。主要用途：1. **执行高级脚本**：运行 PowerShell 脚本 (.ps1) 或复杂的管理命令；2. **现代开发环境**：许多现代开发工具在 PowerShell 下体验更好；3. **交互式会话**：为用户提供一个交互式的 PowerShell 会话。仅支持设置初始工作目录，不支持像 CMD 那样直接传递自动执行的命令（如需自动执行，请考虑使用 `executeCommand` 或 `openProjectTerminal`）。',
  parameters,
  execute: async (params: OpenPowerShellParams) => {
    const { cwd } = params;

    try {
      openPowerShellOrder(cwd);
      return `已打开PowerShell窗口${cwd ? ` (目录: ${cwd})` : ''}`;
    } catch (error) {
      return `打开PowerShell失败: ${String(error)}`;
    }
  },
};
