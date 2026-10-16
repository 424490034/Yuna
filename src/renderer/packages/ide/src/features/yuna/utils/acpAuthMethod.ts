// info 鉴权方法分类：判定 ACP 上报的 auth_methods 属于终端登录还是环境变量
// info 终端登录（terminal-auth）→ 拉起交互终端；env-var → 引导设置环境变量

// info 鉴权方式类型
export type AuthMethodType = 'terminal' | 'env_var' | 'unknown';

// info 鉴权方法原始形状（兼容 _meta.terminal-auth 与 type/env var 两种标记）
export interface AuthMethodSource {
  // info 类型（部分 CLI 用 type: 'env_var'）
  type?: string;
  // info 需要设置的环境变量名
  vars?: unknown[];
  // info 扩展元数据（terminal-auth 在此）
  _meta?: Record<string, unknown>;
}

// info 判定鉴权方式
export function classifyAuthMethod(method: AuthMethodSource): AuthMethodType {
  const meta = method._meta;
  if (meta && typeof meta === 'object' && 'terminal-auth' in meta) {
    return 'terminal';
  }
  if (method.type === 'env_var' || Array.isArray(method.vars)) {
    return 'env_var';
  }
  return 'unknown';
}

// info 是否需要交互终端拉起
export function isTerminalAuth(method: AuthMethodSource): boolean {
  return classifyAuthMethod(method) === 'terminal';
}
