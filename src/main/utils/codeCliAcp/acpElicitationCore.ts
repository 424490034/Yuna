/**
 * acpElicitationCore — ACP elicitation 表单投影纯核心
 * 1. 表单归一：字段名/必填项去重，保留 `__other` 自由输入字段，剔除非法/重复问题
 * 2. 文案去重：消息中与字段标题完全相同的段落只保留一次（字段自身已承载问题）
 * 3. 响应决策：用户提交当前值；超时提交当前值；当前值与初始值一致时不改配置
 */

import type {
  AcpElicitationAction,
  AcpElicitationField,
  AcpElicitationForm,
  AcpElicitationResponsePayload,
  AcpElicitationValue,
} from '../../../shared/types/codeCliAcp';

// info 对外复用共享类型（渲染层与主进程同口径）
export type {
  AcpElicitationAction,
  AcpElicitationField,
  AcpElicitationForm,
  AcpElicitationResponsePayload,
  AcpElicitationValue,
};

/** 表单归一结果 */
export interface AcpElicitationNormalizeResult {
  /** 表单；非 form 模式或字段全部非法时为 null（有文案时转为文本回退表单） */
  form: AcpElicitationForm | null;
  /** 丢弃的字段/问题说明（诊断用） */
  errors: string[];
  /** 是否为不可投影请求的文本回退表单 */
  fallback: boolean;
}

/** 原始 elicitation 请求（兼容 form/url 两种模式） */
export interface AcpElicitationRawRequest {
  /** 模式 */
  mode?: string;
  /** 提示文案 */
  message?: string;
  /** 表单 schema */
  requestedSchema?: unknown;
  /** 超时毫秒数（扩展字段） */
  timeoutMs?: number;
  /** 会话 id */
  sessionId?: string;
  /** 非 form 模式的目标地址（url 等） */
  url?: string;
}

/** 判断是否为普通对象 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 归一文案（压缩空白便于比较） */
function normalizeText(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

/** 解析枚举候选 */
function parseOptions(property: Record<string, unknown>): { value: string; title: string }[] | undefined {
  if (Array.isArray(property.enum)) {
    return property.enum
      .filter((item): item is string => typeof item === 'string')
      .map((value) => ({ value, title: value }));
  }
  if (Array.isArray(property.anyOf)) {
    const options: { value: string; title: string }[] = [];
    for (const item of property.anyOf) {
      if (!isRecord(item) || typeof item.const !== 'string') {
        continue;
      }
      options.push({ value: item.const, title: typeof item.title === 'string' ? item.title : item.const });
    }
    return options.length > 0 ? options : undefined;
  }
  return undefined;
}

/** 归一默认值 */
function parseDefault(property: Record<string, unknown>, type: AcpElicitationField['type']): AcpElicitationValue | undefined {
  const value = property.default;
  if (type === 'boolean') {
    return typeof value === 'boolean' ? value : undefined;
  }
  if (type === 'array') {
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : undefined;
  }
  if (type === 'number' || type === 'integer') {
    return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
  }
  return typeof value === 'string' ? value : undefined;
}

/** 归一单条属性字段（非法返回 null） */
function parseField(
  name: string,
  property: unknown,
  requiredNames: Set<string>,
): { field: AcpElicitationField | null; error?: string } {
  if (!isRecord(property)) {
    return { field: null, error: `字段 ${name} 不是对象` };
  }
  const rawType = property.type;
  const type: AcpElicitationField['type'] | undefined =
    rawType === 'string' ||
    rawType === 'number' ||
    rawType === 'integer' ||
    rawType === 'boolean' ||
    rawType === 'array'
      ? rawType
      : Array.isArray(property.enum)
        ? 'string'
        : undefined;
  if (!type) {
    return { field: null, error: `字段 ${name} 类型不受支持` };
  }
  const field: AcpElicitationField = {
    name,
    title: typeof property.title === 'string' && property.title.trim() ? property.title.trim() : name,
    type,
    required: requiredNames.has(name),
    other: name.endsWith('__other'),
  };
  if (typeof property.description === 'string' && property.description.trim()) {
    field.description = property.description.trim();
  }
  const defaultValue = parseDefault(property, type);
  if (defaultValue !== undefined) {
    field.defaultValue = defaultValue;
  }
  const options = parseOptions(property);
  if (options) {
    field.options = options;
  }
  if (typeof property.maxItems === 'number') {
    field.maxItems = property.maxItems;
  }
  if (typeof property.minItems === 'number') {
    field.minItems = property.minItems;
  }
  return { field };
}

/**
 * 消息文案去重：去掉与字段标题/说明完全相同的段落，并合并连续重复段落
 * @param message 原始文案
 * @param fieldTexts 字段标题与说明
 */
export function dedupeElicitationMessage(message: string, fieldTexts: readonly string[]): string {
  const titles = new Set(fieldTexts.map(normalizeText).filter(Boolean));
  const paragraphs = message
    .split(/\n{2,}/)
    .map((part) => part.trim())
    .filter(Boolean);
  const out: string[] = [];
  const seen = new Set<string>();
  for (const paragraph of paragraphs) {
    const key = normalizeText(paragraph);
    // info 与字段问题完全相同的段落由字段自身承载，不重复展示
    if (titles.has(key) || seen.has(key)) {
      continue;
    }
    seen.add(key);
    out.push(paragraph);
  }
  return out.join('\n\n');
}

/**
 * 构造不可投影请求的文本回退表单（保留完整文案与地址）
 *
 * @param message 原始文案
 * @param url 非 form 模式地址
 * @returns 可编辑文本表单；无任何可保留内容时为 null
 */
export function createElicitationFallbackForm(
  message: string,
  url?: string,
): AcpElicitationForm | null {
  const text = message.trim();
  const address = typeof url === 'string' ? url.trim() : '';
  if (!text && !address) {
    return null;
  }
  const fallbackMessage = [text, address ? `链接：${address}` : ''].filter(Boolean).join('\n\n');
  return {
    message: fallbackMessage,
    fields: [
      {
        name: 'response',
        title: '补充说明',
        type: 'string',
        required: false,
        other: false,
      },
    ],
    required: [],
    schema: {
      type: 'object',
      properties: {
        response: { type: 'string', title: '补充说明' },
      },
      required: [],
    },
  };
}

/**
 * 归一 elicitation 请求为可渲染表单
 * @param raw 原始请求
 */
export function normalizeAcpElicitation(raw: AcpElicitationRawRequest): AcpElicitationNormalizeResult {
  const errors: string[] = [];
  const message = typeof raw.message === 'string' ? raw.message : '';
  // info 非 form 模式（url 等）不投影字段，但有文案/地址时转文本回退，避免静默丢文本
  if (raw.mode !== undefined && raw.mode !== 'form') {
    const fallback = createElicitationFallbackForm(message, raw.url);
    if (fallback) {
      errors.push('非表单请求已转为文本回退');
    }
    return { form: fallback, errors, fallback: fallback !== null };
  }
  if (!isRecord(raw.requestedSchema) || raw.requestedSchema.type !== 'object' || !isRecord(raw.requestedSchema.properties)) {
    errors.push('requestedSchema 不是 object 表单');
    const fallback = createElicitationFallbackForm(message, raw.url);
    if (fallback) {
      errors.push('不可投影表单已转为文本回退');
    }
    return { form: fallback, errors, fallback: fallback !== null };
  }
  const schema = raw.requestedSchema;
  const properties = schema.properties as Record<string, unknown>;
  const rawRequired = Array.isArray(schema.required)
    ? schema.required.filter((item): item is string => typeof item === 'string')
    : [];
  // info 必填项去重并剔除不存在的字段
  const requiredNames = new Set(rawRequired.filter((name) => Object.prototype.hasOwnProperty.call(properties, name)));
  const fields: AcpElicitationField[] = [];
  const dedupedProperties: Record<string, unknown> = {};
  const fieldTexts: string[] = [];
  for (const [name, property] of Object.entries(properties)) {
    const { field, error } = parseField(name, property, requiredNames);
    if (!field) {
      if (error) errors.push(error);
      continue;
    }
    fields.push(field);
    dedupedProperties[name] = property;
    fieldTexts.push(field.title);
    if (field.description) {
      fieldTexts.push(field.description);
    }
  }
  if (fields.length === 0) {
    errors.push('表单没有可渲染字段');
    const fallback = createElicitationFallbackForm(message, raw.url);
    if (fallback) {
      errors.push('空表单已转为文本回退');
    }
    return { form: fallback, errors, fallback: fallback !== null };
  }
  const required = [...requiredNames].filter((name) => fields.some((field) => field.name === name));
  return {
    form: {
      message: dedupeElicitationMessage(message, fieldTexts),
      fields,
      required,
      schema: { ...schema, properties: dedupedProperties, required },
    },
    errors,
    fallback: false,
  };
}

/** 表单初始值（字段默认值） */
export function buildElicitationInitialValues(form: AcpElicitationForm): Record<string, AcpElicitationValue> {
  const values: Record<string, AcpElicitationValue> = {};
  for (const field of form.fields) {
    if (field.defaultValue !== undefined) {
      values[field.name] = field.defaultValue;
    }
  }
  return values;
}

/** 判断字段值是否相等（数组按顺序比较） */
function isSameValue(a: AcpElicitationValue | undefined, b: AcpElicitationValue | undefined): boolean {
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, index) => item === b[index]);
  }
  return a === b;
}

/**
 * 判断表单值相对初始值是否有变更
 * @param initial 初始值
 * @param current 当前值
 */
export function hasElicitationChanges(
  initial: Record<string, AcpElicitationValue>,
  current: Record<string, AcpElicitationValue>,
): boolean {
  const names = new Set([...Object.keys(initial), ...Object.keys(current)]);
  for (const name of names) {
    if (!isSameValue(initial[name], current[name])) {
      return true;
    }
  }
  return false;
}

/**
 * 生成 elicitation 响应
 * - 用户取消/拒绝：原样回传
 * - 超时：提交当前值；当前值与初始值一致时回传 cancel（不改配置）
 * - 用户接受：提交当前值
 * @param params 初始值、当前值、动作与是否超时
 */
export function buildElicitationResponse(params: {
  initial: Record<string, AcpElicitationValue>;
  current: Record<string, AcpElicitationValue>;
  action: AcpElicitationAction;
  timedOut?: boolean;
}): AcpElicitationResponsePayload {
  const { initial, current, action, timedOut } = params;
  if (action === 'cancel' || action === 'decline') {
    return { action };
  }
  if (timedOut && !hasElicitationChanges(initial, current)) {
    // info 超时且用户未做任何修改：不提交、不改配置
    return { action: 'cancel' };
  }
  return { action: 'accept', content: { ...current } };
}
