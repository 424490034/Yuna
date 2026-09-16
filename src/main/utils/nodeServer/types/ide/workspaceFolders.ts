/**
 * workspaceFolders — 多根工作区 folder 数据模型与路径解析纯函数（无 Electron 依赖）。
 *
 * 设计要点：
 * - folders[0] 为主项目（rootKey 固定 'main'），其余为参考项目（rootKey=路径规范化键）
 * - 通道入参 rootKey 缺省一律视为主项目，保证旧调用零改动
 * - 路径解析复用 resolveInRoot 沙箱语义，参考项目内越界同样拒绝
 */

import path from 'node:path';
import { resolveInRoot } from '../../server/ideAsync/workspacePath';

/** 主项目固定 rootKey（文件标识与通道缺省值，保持旧格式兼容的关键常量） */
export const MAIN_ROOT_KEY = 'main';

/** folder 类型：主项目 / 参考项目 */
export type YunaFolderKind = 'main' | 'reference';

/** 工作区 folder（渲染层与主进程共享语义） */
export interface YunaFolder {
  /** 稳定键：主项目为 'main'，参考项目为路径规范化键 */
  rootKey: string;
  /** 规范化绝对路径 */
  absPath: string;
  /** 展示名：basename 或别名 */
  name: string;
  /** folder 类型 */
  kind: YunaFolderKind;
}

/** 与渲染层 normWorkspaceRootKey 语义一致并增强：统一斜杠 + 小写 + 去首尾空白与尾分隔符（拖拽路径去重归一） */
export function normRootKey(p: string): string {
  return p.trim().replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
}

/** 取路径末段作为默认展示名（兼容正反斜杠） */
function basenameOf(p: string): string {
  const norm = p.replace(/\\/g, '/');
  const parts = norm.split('/').filter(Boolean);
  return parts[parts.length - 1] ?? p;
}

/**
 * 构建 folder：规范化绝对路径、派生 rootKey、补默认名称。
 * 主项目 rootKey 固定为 MAIN_ROOT_KEY；非法（非绝对路径）直接抛错。
 */
export function buildFolder(kind: YunaFolderKind, absPath: string, name?: string): YunaFolder {
  if (!path.isAbsolute(absPath)) {
    throw new Error(`folder path must be absolute: ${absPath}`);
  }
  const normalized = path.normalize(absPath.trim());
  return {
    rootKey: kind === 'main' ? MAIN_ROOT_KEY : normRootKey(normalized),
    absPath: normalized,
    name: (name ?? '').trim() || basenameOf(normalized),
    kind,
  };
}

/** resolveInFolder 入参（对象入参，便于扩展） */
export type ResolveInFolderParams = {
  /** folder 列表（主项目在前；可为空数组） */
  folders: YunaFolder[];
  /** 目标 folder 键；缺省/空/'main' 均视为主项目 */
  rootKey?: string;
  /** folder 内相对路径 */
  rel: string;
};

/**
 * 将相对路径解析到指定 folder 根内。
 * @returns folder 根内绝对路径；folder 不存在或越界返回 null
 */
export function resolveInFolder({ folders, rootKey, rel }: ResolveInFolderParams): string | null {
  const key = (rootKey ?? '').trim() || MAIN_ROOT_KEY;
  const folder = folders.find((f) => f.rootKey === key);
  if (!folder) {
    return null;
  }
  return resolveInRoot(folder.absPath, rel);
}

/**
 * 判断两个绝对路径是否存在嵌套关系（相等 / 互为父子目录），用于添加参考项目时的冲突校验。
 * 比较前统一斜杠与小写，避免分隔符与大小写差异误判。
 */
export function isNestedPath(a: string, b: string): boolean {
  const na = normRootKey(a).replace(/\/+$/, '');
  const nb = normRootKey(b).replace(/\/+$/, '');
  if (na === nb) {
    return true;
  }
  const withSep = (p: string) => `${p}/`;
  return na.startsWith(withSep(nb)) || nb.startsWith(withSep(na));
}
