// info Hermes home 解析（HERMES_HOME 覆盖优先，回退平台默认目录，会话内钉死）
// info 读写配置与拉起 Dashboard 必须落到同一个 home，否则配置写盘位置与 CLI 实际读取位置不一致

import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

import { getShellEnv } from '../../shellEnv';

/** Hermes 默认 home（Windows 走 LOCALAPPDATA，其余平台走用户 home） */
export function getHermesDefaultHome(): string {
  if (process.platform === 'win32') {
    const localAppData = process.env.LOCALAPPDATA?.trim();
    const base = localAppData || join(homedir(), 'AppData', 'Local');
    return join(base, 'hermes');
  }
  return join(homedir(), '.hermes');
}

/**
 * 从环境变量中读取 HERMES_HOME（Windows 大小写不敏感，POSIX 精确匹配）。
 * 找不到或为空时返回空串。
 */
export function readHermesHomeEnv(env: NodeJS.ProcessEnv): string {
  if (process.platform !== 'win32') {
    return env.HERMES_HOME?.trim() ?? '';
  }
  const key = Object.keys(env).find(
    (candidate) => candidate.toLowerCase() === 'hermes_home',
  );
  return key ? (env[key]?.trim() ?? '') : '';
}

/**
 * 解析 Hermes home：HERMES_HOME 覆盖优先（绝对化），否则回退平台默认目录。
 * env 缺省时按当前进程环境读取。
 */
export function resolveHermesHome(env: NodeJS.ProcessEnv = process.env): string {
  const override = readHermesHomeEnv(env);
  if (override) return resolve(override);
  return getHermesDefaultHome();
}

// info 会话内钉死的 Promise：shell env 刷新不得改变已解析的 home
let pinnedHermesHome: Promise<string> | null = null;

/**
 * 获取会话钉死的 Hermes home。
 * 首次调用从登录 shell 环境解析（GUI 启动的进程不继承 shell rc 导出的变量），
 * 之后恒定返回同一值，确保配置读写与 Dashboard 进程看到同一个 home。
 */
export function getHermesHome(): Promise<string> {
  pinnedHermesHome ??= getShellEnv()
    .then((env) => resolveHermesHome(env))
    .catch(() => resolveHermesHome(process.env));
  return pinnedHermesHome;
}

/** 仅供测试：清除会话钉死状态 */
export function resetHermesHomeCache(): void {
  pinnedHermesHome = null;
}
