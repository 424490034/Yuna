import path from 'node:path';
import { spawn } from 'node:child_process';
import { homedir } from 'node:os';
import { LogicFuncProps } from '../../../router';
import { buildCodeCliTerminalOrder } from '../../../../aiRuntime/codeCli/terminalSwitch';
import { BasicsProject } from '../../../store/project/basicsProject';

// info 打开编码 CLI 请求体：toolId 为编码 CLI 工具标识，projectId 可选（指定后在项目目录打开）
export type ContextMenuOpenCodeCliRequest = {
  toolId: string;
  projectId?: number;
};

type OpenCodeCliProps = LogicFuncProps<void, ContextMenuOpenCodeCliRequest>;

// info 用系统 PowerShell 新窗口打开编码 CLI，复用终端右键菜单的启动命令串（含已配置连接凭据注入），
// info 默认工作目录为用户主目录，指定项目时在项目本地路径打开，CLI 退出后窗口保持驻留可继续交互
export default async function (requestData: OpenCodeCliProps) {
  const {
    requestBody: {
      body: { toolId, projectId },
    },
  } = requestData;

  // info 校验工具标识
  if (!toolId) {
    throw '缺少编码 CLI 标识';
  }

  // info 构建编码 CLI 启动命令串（未命中 preset 返回 null）
  const orderInfo = await buildCodeCliTerminalOrder(toolId);

  if (!orderInfo) {
    throw '未找到对应的编码 CLI';
  }

  // info 指定项目时以项目本地路径作为工作目录（与终端右键菜单保持一致）
  let workDir = homedir();
  if (projectId) {
    const detail = await BasicsProject.get(projectId);
    // info 项目不存在时 get 返回空对象（customOrders/quickStartList 为空），以 projectLocalPath 判定
    if (!detail?.projectLocalPath) {
      throw '未查询到对应项目';
    }
    workDir = detail.projectLocalPath;
  }

  // info 以 EncodedCommand 方式在系统 PowerShell 新窗口执行，
  // info 避免 cmd 元字符转义与临时脚本落盘（命令串含凭据环境变量）
  const encoded = Buffer.from(orderInfo.order, 'utf16le').toString('base64');
  // info 直接 spawn powershell.exe 且 stdio 为 ignore 时，控制台句柄无效会导致进程立即退出，
  // info 因此经 cmd /c start 创建全新控制台窗口（CREATE_NEW_CONSOLE）再运行 PowerShell
  const cmdPath = path.join(
    process.env.SystemRoot || 'C:\\Windows',
    'System32',
    'cmd.exe',
  );
  const powershellPath = path.join(
    process.env.SystemRoot || 'C:\\Windows',
    'System32',
    'WindowsPowerShell',
    'v1.0',
    'powershell.exe',
  );

  // info 打开独立窗口运行（detached + unref 不阻塞主进程）
  const child = spawn(
    cmdPath,
    [
      '/c',
      'start',
      '',
      powershellPath,
      '-NoExit',
      '-ExecutionPolicy',
      'Bypass',
      '-EncodedCommand',
      encoded,
    ],
    {
      cwd: workDir,
      detached: true,
      stdio: 'ignore',
      windowsHide: false,
    },
  );
  child.unref();
  return 'success';
}
