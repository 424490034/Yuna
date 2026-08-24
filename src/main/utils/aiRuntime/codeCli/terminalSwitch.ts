// info 编码 CLI 终端切换命令构建：在既有终端会话内启动编码 CLI
// info 生成含 MISE 隔离执行 env + provider 凭据 + PATH 前置 shims 的 shell 命令串，
// info 供两个终端右键菜单「重启会话再启动 CLI」与外部会话管理 create(order) 使用

import { delimiter } from 'node:path';
import { homedir } from 'node:os';
import { CODE_CLI_TOOL_PRESET_MAP } from '../../../../shared/data/presets/codeCliTools';
import type { CodeCli } from '../../../../shared/types/codeCli';
import {
  getBinaryExecutionEnv,
  getMiseShimsDir,
  getMiseBinDir,
  dedupePathSegments,
} from '../../binary/binaryEnv';
import {
  buildLaunchEnv,
  resolveToolProvider,
} from '../../nodeServer/server/ai/codeCli/runtime';

// info 会话内启动编码 CLI 的命令结果
export type CodeCliTerminalOrder = {
  // info 完整命令串（含 env 赋值，供新窗口 EncodedCommand 等无 env 注入场景使用）
  order: string;
  // info 工具展示名（菜单标题）
  title: string;
  // info 完整执行环境（供应用内终端创建时注入 pty 进程，避免长命令回显）
  env: Record<string, string>;
  // info 短启动命令（env 已注入进程后仅执行工具启动，无长 env 赋值回显）
  execOrder: string;
};

// info 构建终端内启动编码 CLI 的命令串，未命中 preset 或解析失败返回 null
// info 注意：不注入隔离 HOME/XDG（仅安装子进程使用），避免污染用户真实终端环境
export async function buildCodeCliTerminalOrder(
  toolId: string,
): Promise<CodeCliTerminalOrder | null> {
  const preset = CODE_CLI_TOOL_PRESET_MAP[toolId as CodeCli];
  if (!preset) {
    return null;
  }
  const resolved = await resolveToolProvider(preset.id);
  // info 基础执行 env：MISE 隔离目录 + provider 凭据 + 显式抑制 mise 日志级别（避免继承用户 debug 刷屏）
  const baseEnv: Record<string, string> = {
    ...getBinaryExecutionEnv(),
    ...buildLaunchEnv(preset, resolved),
    MISE_LOG_LEVEL: 'info',
  };
  // info 命令串内 PATH 仅保留托管段（shims + mise bin），原会话 PATH 由 shell 侧 $env:PATH 追加，
  // info 避免把完整系统 PATH 展开进命令串导致超长/中文乱码段随 pty 传输被破坏
  const cmdEnv: Record<string, string> = {
    ...baseEnv,
    PATH: dedupePathSegments(
      [getMiseShimsDir(), getMiseBinDir()].join(delimiter),
    ),
  };
  // info 注入终端进程的完整 PATH：shims + mise bin + 当前进程 PATH，工具可经 PATH 直接解析
  const env: Record<string, string> = {
    ...baseEnv,
    PATH: dedupePathSegments(
      [getMiseShimsDir(), getMiseBinDir(), process.env.PATH ?? ''].join(
        delimiter,
      ),
    ),
  };
  const order =
    process.platform === 'win32'
      ? buildPowerShellOrder(cmdEnv, preset.executable)
      : buildBashOrder(cmdEnv, preset.executable);
  // info 短启动命令：env 已注入进程，仅执行 mise exec 启动工具，消除长 env 命令回显；
  // info 与完整命令串一致用绝对路径调用 mise，规避 PowerShell 5.1 命令发现缓存与 profile 篡改 PATH
  const execOrder =
    process.platform === 'win32'
      ? '& "$env:USERPROFILE\\.yuan-platform\\bin\\mise.exe" exec -- ' +
        preset.executable
      : `"$HOME/.yuan-platform/bin/mise" exec -- ${preset.executable}`;
  return { order, title: preset.name, env, execOrder };
}

// info 转义 PowerShell 双引号字符串内的特殊字符（反引号/双引号/$ 用反引号转义）
function escapePowerShell(value: string): string {
  return value.replace(/[`"$]/g, '`$&');
}

// info 生成 Windows PowerShell 命令：逐项设置 $env（用户目录前缀变量化），最后经 mise exec 启动工具
// info 变量化顺序必须在转义之后：转义后的值再替换 homedir，注入的 $env:USERPROFILE 保留展开语义
// info PATH 以 $env:PATH 追加原会话路径，避免展开完整系统 PATH 导致超长/乱码
// info 用 & "$env:USERPROFILE\...\mise.exe" 绝对路径调用，绕过 PowerShell 5.1 命令发现缓存
function buildPowerShellOrder(env: Record<string, string>, executable: string): string {
  const homeDir = homedir();
  const homeVar = '$env:USERPROFILE';
  const assignments = Object.entries(env).map(([key, value]) => {
    const escaped = escapePowerShell(value).split(homeDir).join(homeVar);
    return key === 'PATH'
      ? `$env:${key}="${escaped};$env:PATH"`
      : `$env:${key}="${escaped}"`;
  });
  const misePath = '"$env:USERPROFILE\\.yuan-platform\\bin\\mise.exe"';
  return `${assignments.join('; ')}; & ${misePath} exec -- ${executable}`;
}

// info 转义 bash 单引号字符串内的单引号
function escapeBashSingle(value: string): string {
  return value.replace(/'/g, `'\\''`);
}

// info 生成 POSIX bash 命令：逐项设置环境变量（用户目录前缀变量化），PATH 保留原值追加，最后经 mise exec 启动工具
function buildBashOrder(env: Record<string, string>, executable: string): string {
  const homeDir = homedir();
  const homeVar = '$HOME';
  const assignments: string[] = [];
  for (const [key, value] of Object.entries(env)) {
    if (key === 'PATH') {
      assignments.push(
        `export PATH="${escapeBashSingle(value).split(homeDir).join(homeVar)}:$PATH"`,
      );
    } else {
      assignments.push(
        `export ${key}='${escapeBashSingle(value).split(homeDir).join(homeVar)}'`,
      );
    }
  }
  const misePath = '"$HOME/.yuan-platform/bin/mise"';
  return `${assignments.join('; ')}; ${misePath} exec -- ${executable}`;
}
