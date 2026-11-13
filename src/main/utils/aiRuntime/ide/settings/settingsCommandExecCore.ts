// info 设置命令执行计划：Windows 优先解析 PATH 中的 .exe，.cmd/.bat 经 ComSpec 安全包装
// info 安全口径：仅包装脚本执行，不启用用户 shell；参数整体引用并转义，禁止字符串拼接注入
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { SettingCommandSpec } from './settingsCommandSpecCore';

// info 执行计划（viaCmdShell 标记是否需要 windowsVerbatimArguments）
export interface SettingCommandExecution {
  // info 最终可执行文件（.cmd/.bat 时为 ComSpec）
  command: string;
  // info 最终参数列表
  args: string[];
  // info 是否经 cmd.exe 包装
  viaCmdShell: boolean;
}

// info 执行计划解析选项（测试注入平台、环境与文件探测）
export interface SettingCommandExecOptions {
  // info 目标平台（缺省 process.platform）
  platform?: NodeJS.Platform;
  // info 环境变量（缺省 process.env）
  env?: NodeJS.ProcessEnv;
  // info 文件存在探测（缺省 fs.existsSync）
  fileExists?: (candidate: string) => boolean;
}

// info 读取 PATH（Windows 环境键大小写不敏感）
function readPathValue(env: NodeJS.ProcessEnv): string {
  const key = Object.keys(env).find((candidate) => candidate.toLowerCase() === 'path');
  return key ? env[key] ?? '' : '';
}

// info 拆分 PATH：去掉引号与空白目录
function pathDirectories(pathValue: string): string[] {
  return pathValue
    .split(';')
    .map((dir) => dir.trim().replace(/^"(.*)"$/, '$1'))
    .filter((dir) => dir.length > 0);
}

// info 在 PATH 中按扩展名查找可执行文件
function findOnPath(
  command: string,
  extension: string,
  options: SettingCommandExecOptions,
): string | undefined {
  const fileExists = options.fileExists ?? existsSync;
  for (const dir of pathDirectories(readPathValue(options.env ?? process.env))) {
    const candidate = join(dir, `${command}${extension}`);
    if (fileExists(candidate)) {
      return candidate;
    }
  }
  return undefined;
}

// info cmd.exe 参数引用：双引号包裹并把内嵌双引号翻倍，空格与元字符留在引号内
// info cmd 在引号内仍会展开 %VAR%，命令行没有可靠转义，含百分号的参数直接拒绝（失败关闭）
function quoteCmdArgument(value: string): string {
  if (value.includes('%')) {
    throw new Error('command argument contains percent');
  }
  return `"${value.replace(/"/g, '""')}"`;
}

// info 组装 ComSpec 调用（/d 禁 AutoRun、/s 保留内层引号、/c 执行单条命令）
function buildCmdShellExecution(
  scriptPath: string,
  args: readonly string[],
  env: NodeJS.ProcessEnv,
): SettingCommandExecution {
  // info verbatim 命令行首段不含引号，ComSpec 路径含空格时退回裸 cmd.exe 由 PATH 解析
  const configuredComspec = env.ComSpec ?? env.COMSPEC;
  const comspec = configuredComspec && !/\s/.test(configuredComspec) ? configuredComspec : 'cmd.exe';
  const commandLine = [scriptPath, ...args].map(quoteCmdArgument).join(' ');
  return {
    command: comspec,
    args: ['/d', '/s', '/c', `"${commandLine}"`],
    viaCmdShell: true,
  };
}

// info 解析执行计划：非 Windows 原样返回；Windows 先 .exe，再 .cmd/.bat，未命中回退原命令
export function resolveSettingCommandExecution(
  spec: SettingCommandSpec,
  options: SettingCommandExecOptions = {},
): SettingCommandExecution {
  if ((options.platform ?? process.platform) !== 'win32') {
    return { command: spec.command, args: spec.args, viaCmdShell: false };
  }
  const env = options.env ?? process.env;
  const exePath = findOnPath(spec.command, '.exe', options);
  if (exePath) {
    return { command: exePath, args: spec.args, viaCmdShell: false };
  }
  const scriptPath =
    findOnPath(spec.command, '.cmd', options) ?? findOnPath(spec.command, '.bat', options);
  if (scriptPath) {
    return buildCmdShellExecution(scriptPath, spec.args, env);
  }
  return { command: spec.command, args: spec.args, viaCmdShell: false };
}
