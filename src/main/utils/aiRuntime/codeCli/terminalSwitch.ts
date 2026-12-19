// info 编码 CLI 终端切换命令构建：在既有终端会话内启动编码 CLI
// info 托管安装：注入 MISE 隔离执行 env + provider 凭据 + PATH 前置 shims，经 mise exec 启动；
// info 系统安装：仅注入 provider 凭据，保持 ambient PATH，直接调用系统可执行文件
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
  resolveProviderConfigBlock,
  detectToolSource,
} from '../../nodeServer/server/ai/codeCli/runtime';
import { resolveLaunchCapability } from './launchCapabilityCore';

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
// info 安装来源感知：系统 PATH 命中（非 mise 托管）时不注入隔离 MISE_*、不前置 mise shims、
// info 不走 mise exec，直接调用系统可执行文件（采用 launchTool isSystemInstall 语义）
export async function buildCodeCliTerminalOrder(
  toolId: string,
): Promise<CodeCliTerminalOrder | null> {
  const preset = CODE_CLI_TOOL_PRESET_MAP[toolId as CodeCli];
  if (!preset) {
    return null;
  }
  const resolved = await resolveToolProvider(preset.id);
  // info 启动副指令：读取当前供应商配置块（与面板同域存储），trim + 白名单校验，
  // info 不安全直接抛错拒绝构建（防命令注入，与启动器同口径拒绝语义）
  const providerConfigBlock = await resolveProviderConfigBlock(preset.id);
  const { parameters } = resolveLaunchCapability({
    providerConfig: providerConfigBlock,
  });
  // info 判定安装来源（只读探测，不触发安装）；未命中（工具未装）时兜底托管，保持既有启动语义
  const source = (await detectToolSource(preset.id, preset.executable)) ?? 'managed';
  const isSystemInstall = source === 'system';
  // info 基础执行 env：provider 凭据 + 平台开关；托管安装额外叠加隔离 MISE_* 并显式抑制 mise 日志级别
  // info （避免继承用户 debug 刷屏）；系统安装保持最小环境，不注入任何 MISE_* 变量
  const launchEnv = buildLaunchEnv(preset, resolved);
  const baseEnv: Record<string, string> = isSystemInstall
    ? { ...launchEnv }
    : { ...getBinaryExecutionEnv(), ...launchEnv, MISE_LOG_LEVEL: 'info' };
  // info 命令串内 PATH：托管安装仅保留托管段（shims + mise bin），原会话 PATH 由 shell 侧 $env:PATH 追加，
  // info 避免把完整系统 PATH 展开进命令串导致超长/中文乱码段随 pty 传输被破坏；
  // info 系统安装不覆盖 PATH，交由 shell 的 ambient PATH 直接解析系统可执行文件
  const cmdEnv: Record<string, string> = isSystemInstall
    ? { ...baseEnv }
    : {
        ...baseEnv,
        PATH: dedupePathSegments(
          [getMiseShimsDir(), getMiseBinDir()].join(delimiter),
        ),
      };
  // info 注入终端进程的完整 PATH：托管安装 shims + mise bin + 当前进程 PATH，工具可经 PATH 直接解析；
  // info 系统安装保持 ambient PATH（系统可执行文件已在其上，无 shims 可前置）
  const env: Record<string, string> = isSystemInstall
    ? { ...baseEnv, PATH: process.env.PATH ?? '' }
    : {
        ...baseEnv,
        PATH: dedupePathSegments(
          [getMiseShimsDir(), getMiseBinDir(), process.env.PATH ?? ''].join(
            delimiter,
          ),
        ),
      };
  const order =
    process.platform === 'win32'
      ? buildPowerShellOrder({
          env: cmdEnv,
          executable: preset.executable,
          isSystemInstall,
          parameters,
        })
      : buildBashOrder({
          env: cmdEnv,
          executable: preset.executable,
          isSystemInstall,
          parameters,
        });
  // info 短启动命令：env 已注入进程，托管安装仅执行 mise exec 启动工具，系统安装直接调用可执行文件，
  // info 消除长 env 命令回显；与完整命令串一致用绝对路径调用 mise，规避 PowerShell 5.1 命令发现缓存与 profile 篡改 PATH
  const execOrderBase = isSystemInstall
    ? preset.executable
    : process.platform === 'win32'
      ? '& "$env:USERPROFILE\\.yuan-platform\\bin\\mise.exe" exec -- ' +
        preset.executable
      : `"$HOME/.yuan-platform/bin/mise" exec -- ${preset.executable}`;
  // info 启动副指令拼接（白名单已封死 shell 元字符，空格直拼两平台安全）
  const execOrder = parameters
    ? `${execOrderBase} ${parameters}`
    : execOrderBase;
  return { order, title: preset.name, env, execOrder };
}

// info 转义 PowerShell 双引号字符串内的特殊字符（反引号/双引号/$ 用反引号转义）
function escapePowerShell(value: string): string {
  return value.replace(/[`"$]/g, '`$&');
}

// info 终端启动命令构建入参（env 注入 + 可执行文件 + 安装形态 + 启动副指令）
interface TerminalOrderBuildInput {
  // info 待注入的环境变量
  env: Record<string, string>;
  // info 工具可执行文件
  executable: string;
  // info 是否系统安装（决定是否用 mise exec 包装）
  isSystemInstall: boolean;
  // info 启动副指令（空串表示不追加，调用前须过白名单校验）
  parameters: string;
}

// info 生成 Windows PowerShell 命令：逐项设置 $env（用户目录前缀变量化），最后启动工具
// info 变量化顺序必须在转义之后：转义后的值再替换 homedir，注入的 $env:USERPROFILE 保留展开语义
// info PATH 以 $env:PATH 追加原会话路径，避免展开完整系统 PATH 导致超长/乱码
// info 托管安装用 & "$env:USERPROFILE\...\mise.exe" 绝对路径调用，绕过 PowerShell 5.1 命令发现缓存；
// info 系统安装直接执行可执行文件（ambient $env:PATH 已可解析）
function buildPowerShellOrder(input: TerminalOrderBuildInput): string {
  const { env, executable, isSystemInstall, parameters } = input;
  const homeDir = homedir();
  const homeVar = '$env:USERPROFILE';
  const assignments = Object.entries(env).map(([key, value]) => {
    const escaped = escapePowerShell(value).split(homeDir).join(homeVar);
    return key === 'PATH'
      ? `$env:${key}="${escaped};$env:PATH"`
      : `$env:${key}="${escaped}"`;
  });
  const launch = isSystemInstall
    ? executable
    : `& "$env:USERPROFILE\\.yuan-platform\\bin\\mise.exe" exec -- ${executable}`;
  // info 启动副指令拼接（白名单已封死 shell 元字符，空格直拼安全）
  const launchWithParams = parameters ? `${launch} ${parameters}` : launch;
  return `${assignments.join('; ')}; ${launchWithParams}`;
}

// info 转义 bash 单引号字符串内的单引号
function escapeBashSingle(value: string): string {
  return value.replace(/'/g, `'\\''`);
}

// info 生成 POSIX bash 命令：逐项设置环境变量（用户目录前缀变量化），PATH 保留原值追加，最后启动工具
// info 托管安装经 "$HOME/.yuan-platform/bin/mise" exec 启动；系统安装直接执行可执行文件（ambient PATH 已可解析）
function buildBashOrder(input: TerminalOrderBuildInput): string {
  const { env, executable, isSystemInstall, parameters } = input;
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
  const launch = isSystemInstall
    ? executable
    : `"$HOME/.yuan-platform/bin/mise" exec -- ${executable}`;
  // info 启动副指令拼接（白名单已封死 shell 元字符，空格直拼安全）
  const launchWithParams = parameters ? `${launch} ${parameters}` : launch;
  return `${assignments.join('; ')}; ${launchWithParams}`;
}
