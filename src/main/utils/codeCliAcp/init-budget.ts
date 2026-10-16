// info ACP initialize 握手预算：首装（npx 包未缓存）走冷启动预算，其余走稳态预算
// info 依据：npx 型启动在首次 spawn 时需先下载包，安装发生在握手窗口内，远超稳态预算

import { basename } from 'node:path';

// info 稳态预算（ms）：启动所需内容已在磁盘
export const STEADY_STATE_INIT_TIMEOUT_MS = 30_000;
// info 冷启动预算（ms）：npx 包首次安装（按最慢实测留足余量）
export const COLD_START_INIT_TIMEOUT_MS = 300_000;
// info 冷启动预算环境覆盖键
const COLD_START_ENV = 'YUAN_ACP_INIT_TIMEOUT_MS';

// info 启动规格（命令 + 参数 + 环境）
export interface InitBudgetSpec {
  // info spawn 命令（可执行名或路径）
  command: string;
  // info spawn 参数
  args: string[];
  // info spawn 环境（缓存条目判定取 npm_config_cache）
  env?: Record<string, string>;
}

// info 预算判定依赖（可注入，便于测试）
export interface InitBudgetDeps {
  // info 判定 npx 包缓存条目是否已存在：true 已缓存 / false 未缓存（首装）/ undefined 不可判定
  isNpxPackageCached?: (spec: InitBudgetSpec) => boolean | undefined;
  // info 环境变量（默认 process.env）
  env?: Record<string, string | undefined>;
}

// info 预算结果
export interface InitBudget {
  // info 超时（ms）
  timeoutMs: number;
  // info 是否为冷启动预算
  coldStart: boolean;
}

// info 判定是否 npx 型启动（npx / npx.cmd）
function isNpxCommand(command: string): boolean {
  const base = basename(command).toLowerCase();
  return base === 'npx' || base === 'npx.cmd';
}

// info 解析冷启动覆盖值（忽略缺失/非数/非正值，回退默认）
function resolveColdStartMs(raw: string | undefined): number {
  if (raw === undefined) {
    return COLD_START_INIT_TIMEOUT_MS;
  }
  const parsed = Number(raw.trim());
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return COLD_START_INIT_TIMEOUT_MS;
  }
  return parsed;
}

// info 计算 initialize 预算：npx 未缓存 → 冷启动；否则（含不可判定/直启）→ 稳态
export function computeInitBudget(spec: InitBudgetSpec, deps: InitBudgetDeps = {}): InitBudget {
  if (!isNpxCommand(spec.command)) {
    return { timeoutMs: STEADY_STATE_INIT_TIMEOUT_MS, coldStart: false };
  }
  const cached = deps.isNpxPackageCached?.(spec);
  if (cached === false) {
    const env = deps.env ?? process.env;
    return { timeoutMs: resolveColdStartMs(env[COLD_START_ENV]), coldStart: true };
  }
  // info 已缓存或不可判定：不可判定不作为首装证据，避免所有无法解析的启动都吃长预算
  return { timeoutMs: STEADY_STATE_INIT_TIMEOUT_MS, coldStart: false };
}
