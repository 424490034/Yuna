/**
 * codeCli 动态终端 profile 枚举（全能终端"已安装的命令端"注入源）。
 *
 * 遍历 codeCli preset 清单，筛选"已安装 + 已配置 provider/model"的标准条目，
 * 生成可直接被 pty spawn 的动态 profile 描述符：
 * - managed 安装：mise shim 真实二进制路径 + MISE_* 隔离环境（对齐 launcher.ts 托管分支）
 * - system 安装：探测绝对路径；.cmd/.bat shim 由 cmd 宿主承载（pty 无法直接 spawn）
 * - 凭据 env 复用 buildLaunchEnv（密钥不落渲染层，仅注入 pty 进程）
 * - antigravity 因 gemini_dir/--model 专属语义暂不注入（面板启动按钮保留）
 */

import { existsSync } from 'node:fs';
import path from 'node:path';

import { CODE_CLI_TOOL_PRESETS } from '../../../../../shared/data/presets/codeCliTools';
import type { CodeCliToolPreset } from '../../../../../shared/types/codeCli';
import type { BuiltinTerminalProfileDescriptor } from './terminalBuiltinProfiles';
import { createCodeCliBuiltinProfile } from './terminalBuiltinProfiles';
import { detectToolSource, resolveToolProvider, buildLaunchEnv } from '../../../nodeServer/server/ai/codeCli/runtime';
import { probeSystemExecutable } from '../../codeCli/systemProbe';
import { getMiseShimsDir, getBinaryEnv } from '../../../binary/binaryEnv';
import { aiLogger } from '../../../logger';

// info 动态 profile id 前缀（渲染层按 builtin: 前缀归入"已安装的命令端"分组）
const CODECLI_PROFILE_ID_PREFIX = 'builtin:codecli-';

// info pty 无法直接 spawn 的 Windows 脚本 shim 扩展名（npm 全局安装产物）
const WINDOWS_SCRIPT_SHIM_EXTENSIONS = new Set(['.cmd', '.bat']);

// info 判断文件是否为需要 cmd 宿主承载的脚本 shim
function isWindowsScriptShim(filePath: string): boolean {
  return WINDOWS_SCRIPT_SHIM_EXTENSIONS.has(path.extname(filePath).toLowerCase());
}

// info env 对象转 profile 的 KEY=VAL 多行文本（按 key 排序保证输出稳定）
function serializeEnv(env: Record<string, string>): string {
  return Object.keys(env)
    .sort()
    .map((key) => `${key}=${env[key]}`)
    .join('\n');
}

// info 单工具动态 profile 构造：managed 走 mise shim + 隔离环境；system 走探测路径（.cmd 由 cmd 宿主承载）
async function buildProfileForTool(preset: CodeCliToolPreset): Promise<BuiltinTerminalProfileDescriptor | null> {
  // info web 型工具（Hermes/DSH/OpenClaw）无终端 CLI 形态，不注入
  if (preset.launchKind !== 'terminal') {
    return null;
  }
  // info 只读安装探测（磁盘事实源），绝不触发懒安装
  const source = await detectToolSource(preset.id, preset.executable);
  if (!source) {
    return null;
  }
  // info 标准条目判定：必须已配置 provider 且带模型（面板双入口保留，未配置者走原路径）
  const resolved = await resolveToolProvider(preset.id);
  if (!resolved?.model) {
    return null;
  }
  // info 凭据 env 按工具语义构建（ANTHROPIC_*/OPENAI_API_KEY 等，密钥不落渲染层）
  const credentialEnv = buildLaunchEnv(preset, resolved, resolved.model);

  if (source === 'managed') {
    // info managed：mise shim 为真实二进制（win32 .exe / posix 无后缀），可直接被 pty spawn
    const ext = process.platform === 'win32' ? '.exe' : '';
    const shimPath = path.join(getMiseShimsDir(), `${preset.executable}${ext}`);
    if (!existsSync(shimPath)) {
      return null;
    }
    // info 隔离环境：shim 解析依赖 MISE_* 定位隔离安装目录 + shims 前置 PATH（对齐 launcher 托管分支）
    const isolatedEnv = getBinaryEnv();
    return createCodeCliBuiltinProfile(preset, shimPath, serializeEnv({ ...isolatedEnv, ...credentialEnv }));
  }

  // info system：探测绝对路径（npm 产物可能是 .cmd/.bat shim，pty 无法直接 spawn）
  const systemPath = await probeSystemExecutable(preset.executable);
  if (!systemPath) {
    return null;
  }
  if (process.platform === 'win32' && isWindowsScriptShim(systemPath)) {
    // info cmd 宿主承载：/d 禁 Autorun、/k 保持交互、call 允许 .cmd 调用后返回交互提示符
    const cmdHost = process.env.ComSpec || 'cmd.exe';
    return createCodeCliBuiltinProfile(
      preset,
      cmdHost,
      serializeEnv(credentialEnv),
      `/d /k call "${systemPath}"`,
    );
  }
  // info .exe 等原生可执行：pty 直接 spawn，env 仅凭据（ambient 环境由 pty 基底提供）
  return createCodeCliBuiltinProfile(preset, systemPath, serializeEnv(credentialEnv));
}

// info 枚举全部可注入的 codeCli 动态终端 profile（单工具异常隔离，不中断整体）
export async function listCodeCliTerminalProfiles(): Promise<BuiltinTerminalProfileDescriptor[]> {
  const profiles: BuiltinTerminalProfileDescriptor[] = [];
  for (const preset of CODE_CLI_TOOL_PRESETS) {
    try {
      const profile = await buildProfileForTool(preset);
      if (profile) {
        profiles.push(profile);
      }
    } catch (error) {
      aiLogger.warn(
        `[terminalCodeCliProfiles] 工具 ${preset.id} 动态 profile 构建失败，已跳过: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }
  return profiles;
}

export { CODECLI_PROFILE_ID_PREFIX };
