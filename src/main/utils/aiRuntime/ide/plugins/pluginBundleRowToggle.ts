/**
 * pluginBundleRowToggle — 用户插件 dsh.bundle.patch 行级开关（官方 override 行语义）。
 *
 * 官方语义：行级开关改写 patch 清单中「最后一条匹配 id 的 override 行」的
 * `disabled` 字段（含模块名断言）；保存后随插件热重载生效——收集期剔除禁用行、
 * 停用链卸载旧行，无需重启进程。
 *
 * 口径：
 *   - `!!js` 表达式控制的 disabled 行不接受布尔改写（求值归 Loader 官方语义）；
 *   - 行 name 必须可解析为插件目录内的模块（与收集期断言一致）；
 *   - 节点级改写走 yaml Document（保留其余行的注释与格式）。
 */
import fs from 'node:fs';
import path from 'node:path';

import type { Document } from 'yaml';

import {
  parseBundlePatchDocument,
  readBundlePatchRowsFromFile,
} from './cordis/cordisBaseBundlePatch';
import {
  isEntryAllowedForPlugin,
  resolvePluginEntryModulePath,
  type PluginEntryResolveOptions,
} from './pluginEntryResolve';
import { isPathInsidePluginRoot } from './pluginProjectScopeCore';
import { markPluginFsSelfWrite } from './pluginFsSelfWrite';
import { readDshBundlePatchPath } from './pluginBundleRowsMount';

/** `!!js` 自定义 tag（yaml 节点形态） */
const JS_EXPR_TAG = 'tag:yaml.org,2002:js';

/** 行视图（面板列表用；包含布尔禁用行与不可解析行） */
export interface PluginBundleRowView {
  /** 行 id */
  id: string;
  /** 模块地址（裸名/相对路径） */
  name: string;
  /** 模块是否可解析（不可解析行挂载期跳过） */
  moduleResolved: boolean;
  /** 解析后的模块绝对路径（不可解析/越界为 null） */
  modulePath: string | null;
  /** 模块是否落在插件目录内（越界行挂载期跳过） */
  insidePluginRoot: boolean;
  /** 模块是否在允许挂载边界内（插件根内或宿主 node_modules 内，且文件存在） */
  moduleAllowed: boolean;
  /** 当前布尔终值（表达式行恒 false——真值由 Loader 求值） */
  disabled: boolean;
  /** disabled 声明形态 */
  disabledKind: 'unset' | 'boolean' | 'expression';
}

/** 行开关写入结果 */
export type PluginBundleRowToggleResult = { ok: true } | { ok: false; error: string };

/** 宽松 Pair 形态（yaml 节点最小假设） */
interface LoosePair {
  key: { value?: unknown };
  value: { value?: unknown; tag?: string } | null;
}

/** 宽松 YAMLMap 形态（items = Pair 数组） */
interface LooseMap {
  items: LoosePair[];
  get(key: string): unknown;
  set(key: string, value: unknown): void;
}

/** 行视图列表（含禁用/不可解析行，供面板展示） */
export function listPluginBundleRowViews(
  installDir: string,
  options: PluginEntryResolveOptions = {},
): PluginBundleRowView[] {
  const patchPath = readDshBundlePatchPath(installDir);
  if (!patchPath) {
    return [];
  }
  return readBundlePatchRowsFromFile(patchPath).map((row) => {
    const resolved = resolvePluginEntryModulePath(installDir, row.name, options);
    const resolvedAbsolute = resolved ? path.resolve(resolved) : null;
    // info 面板真实性：相对路径声明不校验存在（与收集期一致），此处补存在性判定
    const exists = resolvedAbsolute !== null && fs.existsSync(resolvedAbsolute);
    const inside = resolvedAbsolute !== null && isPathInsidePluginRoot(resolvedAbsolute, installDir);
    const allowed =
      exists && resolvedAbsolute !== null && isEntryAllowedForPlugin(installDir, resolvedAbsolute, options);
    const isExpression = Boolean(row.disabled) && typeof row.disabled === 'object';
    return {
      id: row.id,
      name: row.name,
      moduleResolved: exists,
      modulePath: allowed ? resolvedAbsolute : null,
      insidePluginRoot: inside,
      moduleAllowed: allowed,
      disabled: row.disabled === true,
      disabledKind: isExpression ? 'expression' : row.disabled === true || row.disabled === false ? 'boolean' : 'unset',
    };
  });
}

/** patch 文档中按 id 定位「最后一条匹配 override 行」的行映射节点 */
function findLastRowNodeById(doc: Document, rowId: string): LooseMap | null {
  // info 顶层是 patch 序列：每项为含 insert 键的映射，insert 值为行序列
  const contents = doc.contents as unknown as { items?: unknown[] } | null;
  if (!Array.isArray(contents?.items)) {
    return null;
  }
  let last: LooseMap | null = null;
  for (const patchNode of contents.items) {
    const patchMap = patchNode as LooseMap | null;
    const insertNode = patchMap?.get?.('insert') as { items?: unknown[] } | undefined;
    if (!Array.isArray(insertNode?.items)) {
      continue;
    }
    for (const entryNode of insertNode.items) {
      const entryMap = entryNode as LooseMap | null;
      if (entryMap?.get?.('id') === rowId) {
        last = entryMap;
      }
    }
  }
  return last;
}

/** 读取行映射节点指定键的原始值（get 返回已解析值） */
function rowValueOf(rowNode: LooseMap, key: string): unknown {
  try {
    return rowNode.get(key);
  } catch {
    return undefined;
  }
}

/** 读取行映射节点指定键的 value 节点（tag 判定用） */
function rowValueNodeOf(rowNode: LooseMap, key: string): LoosePair['value'] | null {
  const pair = rowNode.items.find((item) => item.key?.value === key);
  return pair?.value ?? null;
}

/**
 * 改写行级开关（官方 override 语义：最后一条匹配 id 的行写入 disabled 布尔）。
 *
 * @param installDir 插件安装目录
 * @param rowId 行 id
 * @param disabled 目标开关状态
 * @param options 解析选项（宿主基准目录可注入）
 * @returns 写入结果（错误码供面板透出）
 */
export function setPluginBundleRowDisabled(
  installDir: string,
  rowId: string,
  disabled: boolean,
  options: PluginEntryResolveOptions = {},
): PluginBundleRowToggleResult {
  const patchPath = readDshBundlePatchPath(installDir);
  if (!patchPath) {
    return { ok: false, error: 'bundle-patch-not-found' };
  }
  let raw: string;
  try {
    raw = fs.readFileSync(patchPath, 'utf8');
  } catch {
    return { ok: false, error: 'bundle-patch-unreadable' };
  }
  const doc = parseBundlePatchDocument(raw, { keepTaggedScalarRaw: true });
  const rowNode = findLastRowNodeById(doc, rowId);
  if (!rowNode) {
    return { ok: false, error: 'bundle-row-not-found' };
  }
  // info 模块名断言：与收集期口径一致（可解析 + 插件目录内）
  const name = rowValueOf(rowNode, 'name');
  if (typeof name !== 'string' || !name.trim()) {
    return { ok: false, error: 'bundle-row-module-unresolved' };
  }
  const resolved = resolvePluginEntryModulePath(installDir, name, options);
  if (!resolved) {
    return { ok: false, error: 'bundle-row-module-unresolved' };
  }
  const resolvedAbsolute = path.resolve(resolved);
  if (!isEntryAllowedForPlugin(installDir, resolvedAbsolute, options)) {
    return { ok: false, error: 'bundle-row-module-outside' };
  }
  // info `!!js` 表达式行不接受布尔改写（求值归 Loader；布尔覆写会丢失表达式语义）
  if (rowValueNodeOf(rowNode, 'disabled')?.tag === JS_EXPR_TAG) {
    return { ok: false, error: 'bundle-row-disabled-expression' };
  }
  rowNode.set('disabled', disabled);
  try {
    fs.writeFileSync(patchPath, doc.toString(), 'utf8');
  } catch {
    return { ok: false, error: 'bundle-patch-unwritable' };
  }
  // info 调用方随后显式热重载，抑制本次写回的 watcher 事件避免重复重载
  markPluginFsSelfWrite(patchPath);
  return { ok: true };
}

/**
 * 热更子行配置（官方 override config 语义：最后一条匹配 id 的行写入 config 整段替换）。
 *
 * 与 disabled 改写同口径：节点级改写保留格式；写盘成功后尝试对已挂载的 Loader 条目
 * 做配置热更（`loader.update`，volatile-only 字段直写不重启、普通字段重挂）。
 *
 * @param installDir 插件安装目录
 * @param rowId 行 id
 * @param config 新配置（整段替换语义，官方口径）
 * @param options 解析选项（宿主基准目录可注入）
 * @returns 写入结果（错误码供面板透出）
 */
export async function setPluginBundleRowConfig(
  installDir: string,
  rowId: string,
  config: Record<string, unknown>,
  options: PluginEntryResolveOptions = {},
): Promise<{ ok: true; hotUpdated: boolean } | { ok: false; error: string }> {
  const patchPath = readDshBundlePatchPath(installDir);
  if (!patchPath) {
    return { ok: false, error: 'bundle-patch-not-found' };
  }
  let raw: string;
  try {
    raw = fs.readFileSync(patchPath, 'utf8');
  } catch {
    return { ok: false, error: 'bundle-patch-unreadable' };
  }
  const doc = parseBundlePatchDocument(raw, { keepTaggedScalarRaw: true });
  const rowNode = findLastRowNodeById(doc, rowId);
  if (!rowNode) {
    return { ok: false, error: 'bundle-row-not-found' };
  }
  // info 模块名断言：与开关改写同口径（可解析 + 插件目录内）
  const name = rowValueOf(rowNode, 'name');
  if (typeof name !== 'string' || !name.trim()) {
    return { ok: false, error: 'bundle-row-module-unresolved' };
  }
  const resolved = resolvePluginEntryModulePath(installDir, name, options);
  if (!resolved) {
    return { ok: false, error: 'bundle-row-module-unresolved' };
  }
  if (!isEntryAllowedForPlugin(installDir, path.resolve(resolved), options)) {
    return { ok: false, error: 'bundle-row-module-outside' };
  }
  rowNode.set('config', config);
  try {
    fs.writeFileSync(patchPath, doc.toString(), 'utf8');
  } catch {
    return { ok: false, error: 'bundle-patch-unwritable' };
  }
  // info 配置改写同样抑制本次写回事件（调用方已走显式同步/热更路径）
  markPluginFsSelfWrite(patchPath);
  // info 官方组合模式：先重读插件 patch 层并重组合，保证新增/覆盖子行与配置一并生效
  try {
    const { getRootCtx } = await import('./cordis/cordisRuntime');
    const { reloadComposedPluginLayer } = await import('./cordis/cordisPluginComposition');
    const ctx = getRootCtx();
    if (ctx && (await reloadComposedPluginLayer(installDir))) {
      return { ok: true, hotUpdated: true };
    }
    const { updateBundleRowConfig } = await import('./cordis/services/cordisBundleMount');
    const hotUpdated = ctx ? await updateBundleRowConfig(ctx, rowId, config) : false;
    return { ok: true, hotUpdated };
  } catch {
    return { ok: true, hotUpdated: false };
  }
}
