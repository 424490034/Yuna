/**
 * syncedConfigProjection — 把运行中插件的 Config 投影为可下发浏览器的同步值。
 *
 * 口径：
 *   1. 仅同步顶层 volatile 字段
 *   2. 剥离所有 `role('secret')` 位置（含 volatile 对象/字典/数组内部）
 *   3. 同步值必须是可无损往返 JSON 的值，否则抛出类型错误
 */
import { isDeepStrictEqual } from 'node:util';

/** Schemastery schema 节点中被投影逻辑读取的结构面 */
export interface SyncedConfigSchemaNode {
  /** 节点类型 */
  type: string;
  /** 元信息（secret 角色与 volatile 标记） */
  meta: { role?: unknown; volatile?: unknown };
  /** object 字段表 */
  dict?: Record<string, SyncedConfigSchemaNode>;
  /** dict/array/transform 子节点 */
  inner?: SyncedConfigSchemaNode;
  /** union/intersect 分支表 */
  list?: SyncedConfigSchemaNode[];
}

/** 浏览器侧可接收的同步配置值（JSON 形状） */
export type SyncedConfigValues = Record<string, unknown>;

/** volatile 活引用（结构识别，不依赖特定副本） */
interface VolatileReference {
  /** 读取当前值 */
  get: () => unknown;
}

/**
 * 判断值是否为 volatile 活引用
 *
 * @param value 候选值
 * @returns 是否活引用
 */
function isReference(value: unknown): value is VolatileReference {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof Reflect.get(value, 'get') === 'function'
  );
}

/**
 * 判断值是否为普通对象记录（非 null 非数组）
 *
 * @param value 候选值
 * @returns 是否记录对象
 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * 读取 schema 节点必须存在的子节点字段
 *
 * @param node schema 节点
 * @param key 子节点键
 * @returns 子节点字段
 */
function part<K extends 'dict' | 'inner' | 'list'>(
  node: SyncedConfigSchemaNode,
  key: K,
): NonNullable<SyncedConfigSchemaNode[K]> {
  const value = node[key];
  if (value === undefined) {
    throw new TypeError(`client-modules: ${node.type} schema has no ${key}`);
  }
  return value;
}

/**
 * 剥离 schema 声明的 secret 位置（union 各分支全部生效）
 *
 * @param node schema 节点
 * @param value 原始值
 * @returns 剥离后的值；secret 位置为 undefined
 */
function stripSecrets(node: SyncedConfigSchemaNode, value: unknown): unknown {
  if (value === undefined || node.meta.role === 'secret') {
    return undefined;
  }
  switch (node.type) {
    case 'object': {
      if (!isRecord(value)) {
        return value;
      }
      const dict = part(node, 'dict');
      // info 未声明键保留，避免 union/intersect 成员相互丢字段
      const undeclared = Object.entries(value).filter(([key]) => !(key in dict));
      return {
        ...Object.fromEntries(undeclared),
        ...collect(Object.entries(dict).map(([key, child]) => [key, child, value[key]])),
      };
    }
    case 'dict': {
      const inner = part(node, 'inner');
      return isRecord(value)
        ? collect(Object.entries(value).map(([key, entry]) => [key, inner, entry]))
        : value;
    }
    case 'array': {
      const inner = part(node, 'inner');
      return Array.isArray(value)
        ? value.map((entry) => stripSecrets(inner, entry)).filter((entry) => entry !== undefined)
        : value;
    }
    case 'union':
    case 'intersect':
      return part(node, 'list').reduce<unknown>(
        (current, child) => stripSecrets(child, current),
        value,
      );
    case 'transform':
      return stripSecrets(part(node, 'inner'), value);
    default:
      return value;
  }
}

/**
 * 按剥离结果重建对象（跳过 undefined 属性）
 *
 * @param properties 属性清单
 * @returns 重建对象
 */
function collect(properties: Array<[string, SyncedConfigSchemaNode, unknown]>): Record<string, unknown> {
  const rebuilt: Record<string, unknown> = {};
  for (const [key, child, entry] of properties) {
    const stripped = stripSecrets(child, entry);
    if (stripped !== undefined) {
      rebuilt[key] = stripped;
    }
  }
  return rebuilt;
}

/**
 * 列出 Config schema 的顶层对象字段（intersect 合并各成员）
 *
 * @param node schema 节点
 * @returns 顶层字段清单
 */
function topFields(node: SyncedConfigSchemaNode): Array<[string, SyncedConfigSchemaNode]> {
  if (node.type === 'object') {
    return Object.entries(part(node, 'dict'));
  }
  if (node.type === 'intersect') {
    return part(node, 'list').flatMap(topFields);
  }
  return [];
}

/**
 * 判断 Config schema 是否声明了顶层 volatile 字段
 *
 * @param schema 插件 Host Config schema
 * @returns 是否至少有一个顶层 volatile 字段
 */
export function hasSyncedFields(schema: SyncedConfigSchemaNode): boolean {
  return topFields(schema).some(([, node]) => node.meta.volatile === true);
}

/**
 * 把生效中的插件配置投影为浏览器同步值
 *
 * @param schema 插件 Host Config schema
 * @param effective fiber 生效配置（volatile 字段为活引用）
 * @param id 包名（诊断信息用）
 * @returns 同步值；无顶层 volatile 字段时为 undefined
 * @throws TypeError 同步值无法无损 JSON 往返时抛出
 */
export function syncedValues(
  schema: SyncedConfigSchemaNode,
  effective: unknown,
  id: string,
): SyncedConfigValues | undefined {
  const fields = topFields(schema).filter(([, node]) => node.meta.volatile === true);
  if (fields.length === 0) {
    return undefined;
  }
  const source = isRecord(effective) ? effective : {};
  const values: Record<string, unknown> = {};
  for (const [key, node] of fields) {
    const raw = source[key];
    const stripped = stripSecrets(node, isReference(raw) ? raw.get() : raw);
    if (stripped === undefined) {
      continue;
    }
    const json = JSON.parse(JSON.stringify(stripped)) as unknown;
    if (!isDeepStrictEqual(json, stripped)) {
      throw new TypeError(
        `client-modules: ${id} Config field ${key} is not lossless JSON and cannot be synced to the browser`,
      );
    }
    values[key] = json;
  }
  return values;
}
