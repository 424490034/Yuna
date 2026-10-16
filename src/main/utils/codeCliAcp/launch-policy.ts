// info ACP launch policy：按 CLI 与当前模式对 spawn 规格做启动期追加
// info codex：追加环境继承策略（inherit=all / include_only=[]）+ 依模式追加沙盒配置（workspace-write / danger-full-access），全访问附 Windows 非提权沙盒
// info 通用：追加 runtime 环境变量

import { CodeCli } from '../../../shared/types/codeCli';
import { normalizeRequestedMode } from './mode-normalize';

// info 可安全追加的 spawn 规格片段
export interface LaunchSpec {
  // info spawn 参数（可追加）
  args: string[];
  // info spawn 环境变量（可追加）
  env: Record<string, string>;
}

// info launch policy 输入
export interface LaunchPolicyInput {
  // info CLI 标识
  cliId: string;
  // info 当前会话模式（原始语义值；启动期先归一）
  mode?: string | null;
  // info 免确认模式对应的后端原生 mode id（模式归一用）
  yoloId?: string | null;
  // info 需注入的运行时环境变量
  runtimeEnv?: Record<string, string>;
}

// info codex 全访问语义值
const CODEX_FULL_ACCESS_VALUES = new Set(['agent-full-access', 'full-access', 'yoloNoSandbox']);

// info codex Windows 非提权沙盒配置
const CODEX_WINDOWS_UNELEVATED_SANDBOX = 'windows.sandbox="unelevated"';

// info codex 环境继承策略：继承全部环境变量（否则注入的 provider env 被裁掉）
const CODEX_SHELL_ENV_INHERIT = 'shell_environment_policy.inherit=all';

// info codex 环境继承策略：不做 include 白名单过滤
const CODEX_SHELL_ENV_INCLUDE_ONLY = 'shell_environment_policy.include_only=[]';

// info codex 模式 → 沙盒模式
function codexSandboxMode(mode?: string | null): 'danger-full-access' | 'workspace-write' {
  const trimmed = mode?.trim();
  return trimmed && CODEX_FULL_ACCESS_VALUES.has(trimmed) ? 'danger-full-access' : 'workspace-write';
}

// info 追加 codex 运行时配置参数（-c key=value）
function pushCodexConfigArg(spec: LaunchSpec, value: string): void {
  spec.args.push('-c', value);
}

// info 就地应用 launch policy 到 spawn 规格（泛型保留原规格类型）
export function applyLaunchPolicy<T extends LaunchSpec>(spec: T, input: LaunchPolicyInput): T {
  // info codex：环境继承策略 + 沙盒配置
  if (input.cliId === CodeCli.OPENAI_CODEX) {
    pushCodexConfigArg(spec, CODEX_SHELL_ENV_INHERIT);
    pushCodexConfigArg(spec, CODEX_SHELL_ENV_INCLUDE_ONLY);
    // info 模式先归一再判定沙盒（'yolo' 等别名归一到全访问语义）
    const normalizedMode = input.mode
      ? normalizeRequestedMode({ cliId: input.cliId, yoloId: input.yoloId ?? null }, input.mode)
      : input.mode;
    const sandboxMode = codexSandboxMode(normalizedMode);
    pushCodexConfigArg(spec, `sandbox_mode="${sandboxMode}"`);
    if (sandboxMode === 'danger-full-access') {
      pushCodexConfigArg(spec, CODEX_WINDOWS_UNELEVATED_SANDBOX);
    }
  }
  // info 运行时环境变量追加
  if (input.runtimeEnv) {
    for (const [name, value] of Object.entries(input.runtimeEnv)) {
      spec.env[name] = value;
    }
  }
  return spec;
}
