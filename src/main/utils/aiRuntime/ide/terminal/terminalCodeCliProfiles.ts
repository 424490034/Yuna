/**
 * codeCli 动态终端 profile 枚举（全能终端"已安装的命令端"注入源）。
 *
 * 遍历 codeCli preset 清单，筛选"已安装 + 已配置 provider/model"的标准条目，
 * 生成 pty 会话 profile 描述符：
 * - win32：统一 PowerShell 宿主展开（-NoLogo 交互态 + 登录脚本敲入 CLI 启动命令；
 *   规避 -Command 自动执行时 TUI 的 TTY 检测静默退出，也规避 pty 直接 spawn
 *   mise shim / npm .cmd shim 的兼容问题）
 * - posix：mise shim / 系统可执行直接 spawn
 * - 凭据 env 复用 buildLaunchEnv（密钥不落渲染层，仅注入 pty 进程）
 * - 枚举结果缓存 15 分钟（mise ls / PATH 探测 / auth-profiles 读取开销大，避免每次
 *   打开终端重复枚举）；设置页刷新按钮走 refreshCodeCliTerminalProfiles 强制失效
 * - antigravity 因 gemini_dir/--model 专属语义暂不注入（面板启动按钮保留）
 */

import { existsSync } from 'node:fs';
import path from 'node:path';

import { CODE_CLI_TOOL_PRESETS } from '../../../../../shared/data/presets/codeCliTools';
import type { CodeCliToolPreset } from '../../../../../shared/types/codeCli';
import type { BuiltinTerminalProfileDescriptor } from './terminalBuiltinProfiles';
import { createCodeCliBuiltinProfile } from './terminalBuiltinProfiles';
import { detectToolSource, resolveToolProvider, buildLaunchEnv, stripModelProviderPrefix } from '../../../nodeServer/server/ai/codeCli/runtime';
import { BinaryPreferenceStore } from '../../../nodeServer/store/ai/binaryPreference';
import { probeSystemExecutable } from '../../codeCli/systemProbe';
import { getMiseShimsDir, getBinaryEnv } from '../../../binary/binaryEnv';
import { aiLogger } from '../../../logger';

// info 动态 profile id 前缀（渲染层按 builtin: 前缀归入"已安装的命令端"分组）
const CODECLI_PROFILE_ID_PREFIX = 'builtin:codecli-';

// info 枚举缓存 TTL：命中期内打开终端直接复用，避免重复探测开销
const CODECLI_PROFILE_CACHE_TTL_MS = 15 * 60 * 1000;

// info 枚举缓存（结果 + 时间戳 + in-flight 去重：并发打开多窗口共享同一次枚举）
let cachedProfiles: BuiltinTerminalProfileDescriptor[] | null = null;
let cachedAt = 0;
let inFlight: Promise<BuiltinTerminalProfileDescriptor[]> | null = null;

// info 探测 PowerShell 宿主：优先 PowerShell 7（pwsh），回退系统自带 powershell.exe
function resolveWindowsPowerShellHost(): string {
  const candidates = [
    path.join(process.env.ProgramFiles || 'C:\\Program Files', 'PowerShell', '7', 'pwsh.exe'),
    path.join(process.env.ProgramFiles || 'C:\\Program Files', 'PowerShell', '7-preview', 'pwsh.exe'),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }
  return 'powershell.exe';
}

// info PowerShell 单引号字符串转义（内部单引号翻倍）
function escapePowerShellSingleQuoted(value: string): string {
  return value.replace(/'/g, "''");
}

// info env 对象转 profile 的 KEY=VAL 多行文本（按 key 排序保证输出稳定）
function serializeEnv(env: Record<string, string>): string {
  return Object.keys(env)
    .sort()
    .map((key) => `${key}=${env[key]}`)
    .join('\n');
}

// info 单工具动态 profile 构造：win32 统一 PowerShell 宿主展开；posix 直接 spawn 可执行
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
  // info 标准条目判定：已配置 provider（store current）且带模型——对齐 launch.ts 启动语义：
  // info 面板选择的模型（store providers[current].modelId，"provider/model" 目录 id）优先，
  // info 回落账户主模型；账户无主模型但面板已选模型（如 anthropic custom 账户）同样视为已配置
  const states = await BinaryPreferenceStore.getToolStates();
  const currentProviderId = states[preset.id]?.current;
  if (!currentProviderId) {
    return null;
  }
  const resolved = await resolveToolProvider(preset.id, currentProviderId);
  if (!resolved) {
    return null;
  }
  const panelModelId = stripModelProviderPrefix(
    states[preset.id]?.providers?.[currentProviderId]?.modelId ?? '',
    currentProviderId,
  );
  const model = panelModelId || resolved.model || '';
  if (!model.trim()) {
    return null;
  }
  // info 凭据 env 按工具语义构建（ANTHROPIC_*/OPENAI_API_KEY 等，密钥不落渲染层；面板所选模型优先）
  const credentialEnv = buildLaunchEnv(preset, resolved, model);

  if (source === 'managed') {
    // info managed：mise shim 为真实二进制（win32 .exe / posix 无后缀）
    const ext = process.platform === 'win32' ? '.exe' : '';
    const shimPath = path.join(getMiseShimsDir(), `${preset.executable}${ext}`);
    if (!existsSync(shimPath)) {
      return null;
    }
    // info 隔离环境：shim 解析依赖 MISE_* 定位隔离安装目录 + shims 前置 PATH（对齐 launcher 托管分支）
    const isolatedEnv = getBinaryEnv();
    if (process.platform === 'win32') {
      return createCodeCliBuiltinProfile(
        preset,
        resolveWindowsPowerShellHost(),
        serializeEnv({ ...isolatedEnv, ...credentialEnv }),
        POWERSHELL_HOST_ARGS,
        buildCodeCliLoginScript(shimPath),
      );
    }
    return createCodeCliBuiltinProfile(preset, shimPath, serializeEnv({ ...isolatedEnv, ...credentialEnv }));
  }

  // info system：探测绝对路径（npm 产物可能是 .cmd/.bat shim，pty 无法直接 spawn）
  const systemPath = await probeSystemExecutable(preset.executable);
  if (!systemPath) {
    return null;
  }
  if (process.platform === 'win32') {
    // info win32 统一 PowerShell 宿主展开：CLI 退出后驻留交互 shell（对齐 cmd /k 语义）
    return createCodeCliBuiltinProfile(
      preset,
      resolveWindowsPowerShellHost(),
      serializeEnv(credentialEnv),
      POWERSHELL_HOST_ARGS,
      buildCodeCliLoginScript(systemPath),
    );
  }
  // info posix 原生可执行/shebang 脚本：pty 直接 spawn，env 仅凭据（ambient 环境由 pty 基底提供）
  return createCodeCliBuiltinProfile(preset, systemPath, serializeEnv(credentialEnv));
}

// info PowerShell 宿主参数：-NoLogo 去 banner（CLI 启动命令经登录脚本通道敲入，不用 -Command 自动执行）
const POWERSHELL_HOST_ARGS = '-NoLogo';

// info CLI 启动登录脚本：会话订阅建立后立即敲入 & 调用命令（对齐用户交互启动路径；
// info expect 置空 = shell 就绪即执行，命令经 conpty 输入缓冲不会丢失）
function buildCodeCliLoginScript(executablePath: string): Array<{ expect: string; send: string; isRegex: boolean; optional: boolean }> {
  return [
    {
      expect: '',
      send: `& '${escapePowerShellSingleQuoted(executablePath)}'`,
      isRegex: false,
      optional: false,
    },
  ];
}

// info 枚举全部可注入的 codeCli 动态终端 profile（单工具异常隔离；结果缓存 15min + in-flight 去重）
export async function listCodeCliTerminalProfiles(): Promise<BuiltinTerminalProfileDescriptor[]> {
  if (cachedProfiles && Date.now() - cachedAt < CODECLI_PROFILE_CACHE_TTL_MS) {
    return cachedProfiles;
  }
  if (inFlight) {
    return inFlight;
  }
  inFlight = (async () => {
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
    cachedProfiles = profiles;
    cachedAt = Date.now();
    return profiles;
  })().finally(() => {
    inFlight = null;
  });
  return inFlight;
}

// info 强制失效缓存（不重枚举；设置页刷新按钮 = invalidate + list，未来配置变更也可主动失效）
export function invalidateCodeCliProfileCache(): void {
  cachedProfiles = null;
  cachedAt = 0;
  inFlight = null;
}

// info 强制失效缓存并重新枚举（设置页刷新按钮消费）
export async function refreshCodeCliTerminalProfiles(): Promise<BuiltinTerminalProfileDescriptor[]> {
  invalidateCodeCliProfileCache();
  return listCodeCliTerminalProfiles();
}

export { CODECLI_PROFILE_ID_PREFIX };
