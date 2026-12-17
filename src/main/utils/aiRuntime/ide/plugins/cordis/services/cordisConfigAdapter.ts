/**
 * cordisConfigAdapter — 插件配置的 Schemastery 链（校验 / 默认值 / 表单元数据）。
 *
 * 职责：
 *   1. resolvePluginConfig：用插件导出的 Config schema 校验原始配置，合并默认值
 *   2. describePluginConfig：把 schema 投影为表单字段元数据（key/type/title/default/description）
 *   3. diffPluginConfig：对比新旧配置，供热更链路判定是否需要重挂插件
 *
 * 约束：schema 缺失时按"无配置"处理（空对象 + 无错误），不伪造默认值。
 */
import type Schema from '@deepseek-ai/schemastery';

/** 表单字段类型（渲染层据此选控件） */
export type PluginConfigFieldType =
  | 'boolean'
  | 'string'
  | 'number'
  | 'enum'
  | 'array'
  | 'object'
  | 'unknown';

/** 表单字段元数据 */
export interface PluginConfigField {
  /** 字段键 */
  key: string;
  /** 控件类型 */
  type: PluginConfigFieldType;
  /** 展示标题（缺省用 key） */
  title: string;
  /** 默认值 */
  defaultValue?: unknown;
  /** 描述文案 */
  description?: string;
  /** 是否必填 */
  required: boolean;
  /** enum 候选值 */
  enumValues?: unknown[];
  /** 数值下限 */
  min?: number;
  /** 数值上限 */
  max?: number;
  /** 是否敏感字段（只写输入，值不下发浏览器） */
  secret?: boolean;
  /** 是否 volatile 字段（热更新不重挂插件） */
  volatile?: boolean;
}

/** 一处被脱敏的敏感字段位置 */
export interface RedactedSecret {
  /** 从配置根到该字段的路径 */
  path: string[];
  /** 脱敏前是否已设置值 */
  set: boolean;
}

/** 脱敏结果（去掉敏感字段的值 + 位置清单） */
export interface RedactedValue {
  /** 脱敏后的值（输入不会被原地修改） */
  value: unknown;
  /** 全部可达的敏感位置（对象属性即使未设置也列出） */
  secrets: RedactedSecret[];
}

/** 配置解析结果 */
export interface PluginConfigResolution {
  /** 校验并合并默认值后的配置 */
  config: Record<string, unknown>;
  /** 校验错误（为空表示成功） */
  errors: string[];
}

/** 配置变更判定结果 */
export interface PluginConfigChange {
  /** 是否发生变化 */
  changed: boolean;
  /** 变化字段键 */
  changedKeys: string[];
}

/** 可能为 undefined 的 schema 类型 */
type OptionalSchema = Schema | undefined;

/**
 * 归一配置原始值（非对象按空对象处理）
 *
 * @param raw 原始配置
 * @returns 对象形态配置
 */
function normalizeRawConfig(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  return { ...(raw as Record<string, unknown>) };
}

/** 官方 volatile 协议写入符号（`Symbol.for` 跨 ESM/CJS 副本稳定；活引用必含该键） */
const VOLATILE_WRITE = Symbol.for('cosmokit.volatile.write');

/** volatile 字段解析结果（Schemastery 的活引用形态：读 get() 得当前值） */
interface VolatileRef {
  /** 读取当前值 */
  get: () => unknown;
}

/**
 * 判断是否为 volatile 活引用
 *
 * 按官方协议符号识别，而不是「有 get 方法」这类形态猜测：Map / URLSearchParams /
 * 带 get() 的类实例同样是对象且有 get，按形态识别会把它们当成活引用读掉。
 *
 * @param value 候选值
 * @returns 是否活引用
 */
function isVolatileRef(value: unknown): value is VolatileRef {
  return (
    value !== null &&
    typeof value === 'object' &&
    VOLATILE_WRITE in value &&
    typeof (value as { get?: unknown }).get === 'function'
  );
}

/**
 * 判断是否为可安全逐键遍历的普通对象（字面量 / null 原型）
 *
 * @param value 候选对象
 * @returns 是否普通对象
 */
function isPlainRecord(value: object): boolean {
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * 深拷贝并把 volatile 活引用替换成其当前值（内部实现，带环保护）
 *
 * 只展开普通对象与数组；Date / RegExp / ArrayBuffer / TypedArray / 类实例等不透明对象
 * 原样保留——按 Object.keys 逐键拷贝会把它们毁成空对象。官方 volatile 快照只允许
 * 普通对象与数组，故这些对象内部不会藏活引用。
 *
 * @param value 含活引用的配置值
 * @param ancestors 当前递归路径上的对象（环检测）
 * @returns 全部为普通值的深拷贝
 */
function unwrapVolatileValue(value: unknown, ancestors: Set<object>): unknown {
  if (isVolatileRef(value)) {
    return unwrapVolatileValue(value.get(), ancestors);
  }
  if (Array.isArray(value)) {
    if (ancestors.has(value)) {
      return value;
    }
    ancestors.add(value);
    try {
      return value.map((entry) => unwrapVolatileValue(entry, ancestors));
    } finally {
      ancestors.delete(value);
    }
  }
  if (value !== null && typeof value === 'object') {
    if (!isPlainRecord(value)) {
      // info 不透明对象原样保留（结构化克隆/JSON 各自有原生处理）
      return value;
    }
    if (ancestors.has(value)) {
      return value;
    }
    ancestors.add(value);
    try {
      const source = value as Record<string, unknown>;
      const out: Record<string, unknown> = {};
      for (const key of Object.keys(source)) {
        out[key] = unwrapVolatileValue(source[key], ancestors);
      }
      return out;
    } finally {
      ancestors.delete(value);
    }
  }
  return value;
}

/**
 * 深拷贝并把 volatile 活引用替换成其当前值
 *
 * Schemastery 把 `.volatile()` 字段解析成 `{ get() }` 活引用：进程内可直接读取，
 * 但跨 JSON-RPC 序列化时函数属性被丢弃成 `{}`，插件侧随后读到的每个字段都是空对象，
 * 表现为配置面板永远显示默认值、开关保存后不生效。宿主配置面（落盘 / RPC 下发 /
 * 结构化克隆）统一走本函数展开成普通值；写回 Loader 时由 schema 解析重新包装。
 *
 * @param value 含活引用的配置值
 * @returns 全部为普通值的深拷贝
 */
export function unwrapVolatileConfig(value: unknown): unknown {
  return unwrapVolatileValue(value, new Set<object>());
}

/**
 * 校验并合并默认值
 *
 * @param schema 插件导出的 Schemastery schema（可为空）
 * @param rawConfig 原始配置
 * @returns 解析结果（成功含默认值合并后的配置，volatile 字段已展开为普通值）
 */
export function resolvePluginConfig(
  schema: OptionalSchema,
  rawConfig: unknown,
): PluginConfigResolution {
  const raw = normalizeRawConfig(rawConfig);
  if (!schema) {
    return { config: raw, errors: [] };
  }
  try {
    const resolved = unwrapVolatileConfig(schema(raw));
    const config =
      resolved && typeof resolved === 'object' && !Array.isArray(resolved)
        ? (resolved as Record<string, unknown>)
        : unwrapVolatileConfig(raw) as Record<string, unknown>;
    return { config, errors: [] };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    // info 校验失败时 raw 可能已被 schema 原地写入活引用，同样展开后再回传
    return { config: unwrapVolatileConfig(raw) as Record<string, unknown>, errors: [message] };
  }
}

/**
 * 剔除持久化配置中已不合法（无法通过该字段 schema 校验）的顶层键
 *
 * 历史版本曾把 volatile 活引用直接落盘，JSON 序列化后退化为 `{}`；这类脏值会让
 * 整包 schema 校验恒失败，配置面板因此永久不可写。逐键校验后把非法键按「未设置」
 * 处理，由 schema 默认值补齐，使存量脏配置自愈；未知键原样保留（schema 可能忽略）。
 *
 * @param schema 插件导出的 Schemastery schema（可为空）
 * @param raw 已持久化的配置对象
 * @returns 剔除非法键后的配置对象
 */
export function sanitizePersistedConfig(
  schema: OptionalSchema,
  raw: Record<string, unknown>,
): Record<string, unknown> {
  const dict = (schema as { dict?: Record<string, OptionalSchema> } | undefined)?.dict;
  if (!dict || typeof dict !== 'object') {
    return raw;
  }
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(raw)) {
    const child = dict[key];
    if (!child) {
      out[key] = raw[key];
      continue;
    }
    try {
      child(raw[key]);
      out[key] = raw[key];
    } catch {
      // info 该键持久值已损坏（如活引用被序列化成 `{}`）：按未设置处理，回落默认值
    }
  }
  return out;
}

/**
 * 把 schema 节点类型归一为表单字段类型
 *
 * @param schema schema 节点
 * @returns 表单字段类型
 */
function toFieldType(schema: Schema): PluginConfigFieldType {
  const type = typeof schema.type === 'string' ? schema.type : '';
  switch (type) {
    case 'boolean':
    case 'string':
      return type;
    case 'number':
    case 'natural':
    case 'percent':
      return 'number';
    case 'array':
    case 'tuple':
      return 'array';
    case 'object':
    case 'dict':
    case 'intersect':
      return 'object';
    case 'union':
      // info 单值 union 视为枚举（DSH 插件常用 union 表达 enum）
      return schema.list && schema.list.length > 1 ? 'enum' : 'unknown';
    case 'const':
      return 'enum';
    default:
      return 'unknown';
  }
}

/**
 * 提取 enum 候选值（union 的各分支 const 值）
 *
 * @param schema schema 节点
 * @returns 候选值数组（无则 undefined）
 */
function extractEnumValues(schema: Schema): unknown[] | undefined {
  if (schema.type === 'const') {
    return [schema.value];
  }
  if (schema.type !== 'union' || !Array.isArray(schema.list)) {
    return undefined;
  }
  const values: unknown[] = [];
  for (const branch of schema.list) {
    if (branch.type === 'const') {
      values.push(branch.value);
    }
  }
  return values.length > 0 ? values : undefined;
}

/**
 * 提取默认值（schema.meta.default）
 *
 * @param schema schema 节点
 * @returns 默认值
 */
function extractDefault(schema: Schema): unknown {
  const meta = schema.meta as { default?: unknown } | undefined;
  return meta?.default;
}

/**
 * 投影 schema 为表单字段元数据
 *
 * @param schema 插件导出的 Schemastery schema（可为空）
 * @returns 字段元数据数组（无 schema 时为空）
 */
export function describePluginConfig(schema: OptionalSchema): PluginConfigField[] {
  // info Schemastery 的 schema 实例是可调用函数，不能用 typeof === 'object' 判定
  if (!schema) {
    return [];
  }
  const dict = schema.dict;
  if (!dict || typeof dict !== 'object') {
    return [];
  }
  const fields: PluginConfigField[] = [];
  for (const [key, rawChild] of Object.entries(dict)) {
    // info schemastery 3.20 的 dict 值类型放宽为 unknown，这里按 schema 形状收窄
    const child = rawChild as Schema;
    // info hidden 字段不进入表单
    if ((child.meta as { hidden?: boolean } | undefined)?.hidden) {
      continue;
    }
    const meta = (child.meta ?? {}) as {
      description?: string;
      required?: boolean;
      min?: number;
      max?: number;
    };
    const type = toFieldType(child);
    const enumValues = type === 'enum' ? extractEnumValues(child) : undefined;
    const description =
      typeof meta.description === 'string' ? meta.description : undefined;
    const isSecret = (meta as { role?: unknown }).role === 'secret';
    const defaultLiteral = extractDefault(child);
    fields.push({
      key,
      type,
      title: key,
      ...(!isSecret && defaultLiteral !== undefined ? { defaultValue: defaultLiteral } : {}),
      ...(description ? { description } : {}),
      required: !isSecret && (meta.required === true || (defaultLiteral === undefined && meta.required !== false)),
      ...(enumValues ? { enumValues } : {}),
      ...(typeof meta.min === 'number' ? { min: meta.min } : {}),
      ...(typeof meta.max === 'number' ? { max: meta.max } : {}),
      ...(isSecret ? { secret: true } : {}),
      ...((meta as { volatile?: unknown }).volatile === true ? { volatile: true } : {}),
    });
  }
  return fields;
}

/** 脱敏遍历用的 schema 最小结构面 */
interface RedactSchemaNode {
  /** 节点类型 */
  type?: string;
  /** 元信息（仅读取 secret 角色） */
  meta?: { role?: unknown };
  /** object 属性表 */
  dict?: Record<string, RedactSchemaNode>;
  /** dict/array/transform 子节点 */
  inner?: RedactSchemaNode;
  /** union/intersect 分支表 */
  list?: RedactSchemaNode[];
}

/** 判断是否为可递归的普通对象记录 */
function isRedactRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * 递归剥离 schema 声明的 secret 字段（union 各分支全部生效）
 *
 * @param node schema 节点
 * @param value 待处理值
 * @param path 当前路径
 * @param secrets 敏感位置收集列表
 * @returns 剥离后的值
 */
function walkRedact(
  node: RedactSchemaNode | undefined,
  value: unknown,
  path: string[],
  secrets: RedactedSecret[],
): unknown {
  if (node === undefined) {
    return value;
  }
  if (node.meta?.role === 'secret') {
    secrets.push({ path, set: value !== undefined });
    return undefined;
  }
  switch (node.type) {
    case 'object': {
      const properties = node.dict ?? {};
      const source = isRedactRecord(value) ? value : undefined;
      const rebuilt: Record<string, unknown> = {};
      if (source !== undefined) {
        for (const [key, entry] of Object.entries(source)) {
          if (key in properties) {
            continue;
          }
          rebuilt[key] = entry;
        }
      }
      for (const [key, child] of Object.entries(properties)) {
        const stripped = walkRedact(child, source?.[key], [...path, key], secrets);
        if (stripped !== undefined) {
          rebuilt[key] = stripped;
        }
      }
      return source === undefined && Object.keys(rebuilt).length === 0 ? value : rebuilt;
    }
    case 'dict': {
      if (!isRedactRecord(value)) {
        return value;
      }
      const rebuilt: Record<string, unknown> = {};
      for (const [key, entry] of Object.entries(value)) {
        const stripped = walkRedact(node.inner, entry, [...path, key], secrets);
        if (stripped !== undefined) {
          rebuilt[key] = stripped;
        }
      }
      return rebuilt;
    }
    case 'array': {
      if (!Array.isArray(value)) {
        return value;
      }
      return value.map((entry, index) => walkRedact(node.inner, entry, [...path, String(index)], secrets));
    }
    case 'union':
    case 'intersect':
      return (node.list ?? []).reduce(
        (current, child) => walkRedact(child, current, path, secrets),
        value,
      );
    case 'transform':
      return walkRedact(node.inner, value, path, secrets);
    default:
      return value;
  }
}

/**
 * 剥离值中所有 schema 声明的 secret 字段（不修改输入）
 *
 * @param schema 插件导出的 Schemastery schema（可为空）
 * @param value 待脱敏值
 * @returns 脱敏后的值与有序敏感位置清单（在值中未出现的属性也列出）
 */
export function redactSecrets(schema: OptionalSchema, value: unknown): RedactedValue {
  const secrets: RedactedSecret[] = [];
  const stripped = walkRedact(
    schema as unknown as RedactSchemaNode | undefined,
    value,
    [],
    secrets,
  );
  const positions = new Map<string, RedactedSecret>();
  for (const secret of secrets) {
    const key = JSON.stringify(secret.path);
    const previous = positions.get(key);
    positions.set(key, { ...secret, set: secret.set || previous?.set === true });
  }
  return { value: stripped, secrets: [...positions.values()] };
}

/**
 * 浅合并配置层级（普通对象递归合并，其余值整体覆盖）
 *
 * @param under 底层值
 * @param over 覆盖值（不携带 undefined 项）
 * @returns 合并结果
 */
export function mergeConfigLayers(under: unknown, over: unknown): unknown {
  if (!isRedactRecord(under) || !isRedactRecord(over)) {
    return over;
  }
  const merged: Record<string, unknown> = { ...under };
  for (const [key, value] of Object.entries(over)) {
    merged[key] = Object.hasOwn(merged, key) ? mergeConfigLayers(merged[key], value) : value;
  }
  return merged;
}

/**
 * 把路径值写入根值（不可变方式逐层克隆，中间缺失时创建普通对象）
 *
 * @param root 根值
 * @param path 路径
 * @param value 写入值
 * @returns 写入后的新根值
 */
function setValueAtPath(root: unknown, path: readonly string[], value: unknown): unknown {
  const [head, ...rest] = path;
  if (head === undefined) {
    return value;
  }
  if (Array.isArray(root)) {
    const copy = [...root];
    const index = Number(head);
    copy[index] = setValueAtPath(copy[index], rest, value);
    return copy;
  }
  const source = isRedactRecord(root) ? root : {};
  return {
    ...source,
    [head]: setValueAtPath(source[head], rest, value),
  };
}

/**
 * 按路径读取值（中间缺失返回 undefined）
 *
 * @param root 根值
 * @param path 路径
 * @returns 路径上的值
 */
function getValueAtPath(root: unknown, path: readonly string[]): unknown {
  let cursor: unknown = root;
  for (const key of path) {
    if (Array.isArray(cursor)) {
      cursor = cursor[Number(key)];
    } else if (isRedactRecord(cursor)) {
      cursor = cursor[key];
    } else {
      return undefined;
    }
  }
  return cursor;
}

/**
 * 稀疏写入：保留提交中未重述的既有 secret 字段（缺少中间路径时创建普通对象）
 *
 * @param schema 插件导出的 Schemastery schema（可为空）
 * @param previous 已保存的完整配置
 * @param incoming 本次提交的配置（可能已剔除 secret）
 * @returns 补回未重述 secret 的新配置
 */
export function restoreRedactedSecrets(
  schema: OptionalSchema,
  previous: Record<string, unknown>,
  incoming: Record<string, unknown>,
): Record<string, unknown> {
  const { secrets } = redactSecrets(schema, previous);
  if (secrets.length === 0) {
    return incoming;
  }
  let next: unknown = incoming;
  for (const secret of secrets) {
    if (secret.path.length === 0) {
      continue;
    }
    if (!secret.set) {
      continue;
    }
    const previousValue = getValueAtPath(previous, secret.path);
    if (previousValue === undefined) {
      continue;
    }
    if (getValueAtPath(incoming, secret.path) !== undefined) {
      continue;
    }
    next = setValueAtPath(next, secret.path, previousValue);
  }
  return isRedactRecord(next) ? next : incoming;
}

/**
 * 对比两份配置（浅比较，键集合并后逐键比 value）
 *
 * @param previous 旧配置
 * @param next 新配置
 * @returns 变更判定
 */
export function diffPluginConfig(previous: unknown, next: unknown): PluginConfigChange {
  const before = normalizeRawConfig(previous);
  const after = normalizeRawConfig(next);
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  const changedKeys: string[] = [];
  for (const key of keys) {
    if (!Object.is(before[key], after[key])) {
      changedKeys.push(key);
    }
  }
  return { changed: changedKeys.length > 0, changedKeys: changedKeys.sort() };
}
