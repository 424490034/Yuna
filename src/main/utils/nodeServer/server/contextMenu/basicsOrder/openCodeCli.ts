import path from 'node:path';
import { spawn } from 'node:child_process';
import { homedir } from 'node:os';
import { shell } from 'electron';
import { LogicFuncProps } from '../../../router';
import { buildCodeCliTerminalOrder } from '../../../../aiRuntime/codeCli/terminalSwitch';
import { startDeepSeekHarness } from '../../../../aiRuntime/codeCli/deepSeekHarness/service';
import { BinaryPreferenceStore } from '../../../store/ai/binaryPreference';
import { BasicsProject } from '../../../store/project/basicsProject';
import {
  isApiGatewayProviderId,
  normalizeDeepSeekHarnessSettings,
} from '../../../../../../shared/types/codeCli';
import type {
  CodeCli,
  DeepSeekHarnessStartInput,
} from '../../../../../../shared/types/codeCli';
import { CODE_CLI_TOOL_PRESET_MAP } from '../../../../../../shared/data/presets/codeCliTools';
import { canOpenWebBrowserExternally } from '../../../../../../shared/openclaw/web-browser';

// info 打开编码 CLI 请求体：toolId 为编码 CLI 工具标识，projectId 可选（指定后在项目目录打开/作 Web 工作区）
export type ContextMenuOpenCodeCliRequest = {
  toolId: string;
  projectId?: number;
};

type OpenCodeCliProps = LogicFuncProps<void, ContextMenuOpenCodeCliRequest>;

// info Web 托管型工具打开：读取该工具已选 provider/model 配置，以项目目录为工作区启动 Web 服务后打开浏览器
async function openWebHostedCli(
  toolId: string,
  projectId?: number,
): Promise<string> {
  const states = await BinaryPreferenceStore.getToolStates();
  const state = states[toolId];
  const currentId = state?.current ?? null;
  const providerCfg = currentId ? state?.providers?.[currentId] : undefined;
  if (!providerCfg) {
    throw '未配置模型供应商，请先在编码 CLI 面板为 DeepSeek Harness 选择供应商与模型';
  }
  const modelId = providerCfg.modelId ?? null;
  if (!modelId) {
    throw '未选择模型，请先在编码 CLI 面板为 DeepSeek Harness 选择模型';
  }
  // info providerCfg 已存在即表明 currentId 非空（providerCfg 由 currentId 解析而来）
  const providerId = currentId as string;
  const settings = normalizeDeepSeekHarnessSettings(providerCfg.config);

  // info 指定项目时以其本地路径作为 Web 工作区（dsh web 启动 cwd），未指定则用默认工作区
  let workspaceDir: string | undefined;
  if (projectId) {
    const detail = await BasicsProject.get(projectId);
    if (!detail?.projectLocalPath) {
      throw '未查询到对应项目';
    }
    workspaceDir = detail.projectLocalPath;
  }

  const startInput: DeepSeekHarnessStartInput = {
    mode: isApiGatewayProviderId(providerId) ? 'gateway' : 'direct',
    uniqueModelId: modelId,
    agentPreset: settings.agentPreset,
    permissionMode: settings.permissionMode,
    workspaceDir,
  };
  const result = await startDeepSeekHarness(startInput);
  if (!result.success) {
    throw result.message || 'DeepSeek Harness 启动失败';
  }
  // info 启动就绪后于系统默认浏览器打开 Web UI
  if (!canOpenWebBrowserExternally(result.url)) {
    throw 'DeepSeek Harness 已就绪但 Web 地址无效，请手动打开';
  }
  shell.openExternal(result.url);
  return 'success';
}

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

  // info Web 托管型工具（如 DeepSeek Harness）走"启动 Web 服务 + 浏览器打开"链路，
  // info 非项目目录终端启动语义，直接路由后返回
  const preset = CODE_CLI_TOOL_PRESET_MAP[toolId as CodeCli];
  if (preset?.launchKind === 'web') {
    return openWebHostedCli(toolId, projectId);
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
