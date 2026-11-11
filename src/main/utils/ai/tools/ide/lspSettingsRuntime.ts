// info yuna lsp 扁平 overrides → omp lsp.* 点分设置键映射（主进程与 worker 共用纯函数，无运行时依赖）

/** yuna 侧 LSP 会话级设置（扁平形状，与 settings lsp 段字段同名） */
export interface YunaLspOverrides {
  /** 内核总开关 */
  enabled?: boolean;
  /** 懒启动（首次使用才拉起语言服务器） */
  lazy?: boolean;
  /** 共享语言服务器（mux 客户端路径） */
  shared?: boolean;
  /** 写后格式化 */
  formatOnWrite?: boolean;
  /** 写后诊断 */
  diagnosticsOnWrite?: boolean;
  /** 编辑后诊断 */
  diagnosticsOnEdit?: boolean;
  /** 诊断去重 */
  diagnosticsDeduplicate?: boolean;
  /** 请求超时（秒，白名单 10/20/30/60/120/300） */
  requestTimeout?: number;
}

/** yuna 字段名 → omp lsp.* 设置键 */
const OVERRIDE_KEY_MAP = {
  enabled: 'lsp.enabled',
  lazy: 'lsp.lazy',
  shared: 'lsp.shared',
  formatOnWrite: 'lsp.formatOnWrite',
  diagnosticsOnWrite: 'lsp.diagnosticsOnWrite',
  diagnosticsOnEdit: 'lsp.diagnosticsOnEdit',
  diagnosticsDeduplicate: 'lsp.diagnosticsDeduplicate',
  requestTimeout: 'lsp.requestTimeout',
} as const;

/** 请求超时白名单（秒，与 omp 设置面板一致） */
const REQUEST_TIMEOUT_ALLOWED: readonly number[] = [10, 20, 30, 60, 120, 300];

/** 判定值是否为合法 yuna lsp overrides 形状（undefined 合法表示全部走默认；字段类型非法即拒绝） */
export function isYunaLspOverrides(value: unknown): value is YunaLspOverrides | undefined {
  if (value === undefined) return true;
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Record<string, unknown>;
  const booleanKeys: readonly (keyof YunaLspOverrides)[] = [
    'enabled',
    'lazy',
    'shared',
    'formatOnWrite',
    'diagnosticsOnWrite',
    'diagnosticsOnEdit',
    'diagnosticsDeduplicate',
  ];
  for (const key of booleanKeys) {
    const field = candidate[key];
    if (field !== undefined && typeof field !== 'boolean') return false;
  }
  const timeout = candidate.requestTimeout;
  if (timeout !== undefined && (typeof timeout !== 'number' || !REQUEST_TIMEOUT_ALLOWED.includes(timeout))) {
    return false;
  }
  return true;
}

/** 判定 yuna lsp overrides 是否启用（唯一判定口径：仅显式 false 视为关闭，未配置保持内核默认开启） */
export function isYunaLspEnabled(overrides: YunaLspOverrides | undefined): boolean {
  return overrides?.enabled !== false;
}

/** 映射 yuna 扁平 overrides 为 omp 点分设置键；仅映射出现项（undefined 不进结果，保持 omp 默认值生效） */
export function mapYunaLspOverridesToOmp(
  overrides: YunaLspOverrides | undefined,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!overrides) return out;
  for (const [key, value] of Object.entries(overrides)) {
    if (value === undefined) continue;
    const ompKey = OVERRIDE_KEY_MAP[key as keyof typeof OVERRIDE_KEY_MAP];
    if (ompKey) out[ompKey] = value;
  }
  return out;
}

