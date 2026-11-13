// info 设置值守卫（类型判定 / 归一化 / 校验）
import { prepareSettingValue } from './settingsValueGuardCore';

// info 设置项类型
export type SettingType = 'boolean' | 'string' | 'number' | 'enum' | 'array' | 'record';

// info 设置项定义（注册输入）
export interface SettingDefinition {
  // info 点分 id（如 agent.xdevTools），直映射现有嵌套设置键
  id: string;
  // info 类型
  type: SettingType;
  // info 默认值
  default: unknown;
  // info 人类可读描述（进 cfg:// 树注释）
  description?: string;
  // info enum 允许值
  enumValues?: readonly string[];
  // info 凭证标记（读/导出脱敏）
  credential?: boolean;
  // info 写入前校验（加载 / 解析 / 写入统一执行）
  validate?: (value: unknown) => void;
  // info 归一化（写入 / 加载 / 解析前统一钳制）
  normalize?: (value: unknown) => unknown;
}

// info 设置项句柄（注册表对外视图）
export interface SettingHandle {
  // info 点分 id
  readonly id: string;
  // info id 段拆分
  readonly segments: readonly string[];
  // info 原始定义
  readonly definition: SettingDefinition;
  // info 默认值（每次返回克隆，防外部改写）
  readonly default: unknown;
  // info 类型
  readonly type: SettingType;
  // info enum 允许值
  readonly enumValues: readonly string[];
  // info 凭证标记
  readonly isCredential: boolean;
  // info 类型化文本解析
  parse(text: string): unknown;
}

// info 注册表：id → 句柄
const byId = new Map<string, SettingHandle>();

// info 声明顺序
const ordered: SettingHandle[] = [];

// info 深拷贝（default 防外部改写）
function cloneValue<T>(value: T): T {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  return JSON.parse(JSON.stringify(value)) as T;
}

// info boolean 文本解析（true/1/yes/on 与 false/0/no/off）
function parseBoolean(text: string): boolean {
  const normalized = text.trim().toLowerCase();
  if (['true', '1', 'yes', 'on'].includes(normalized)) {
    return true;
  }
  if (['false', '0', 'no', 'off'].includes(normalized)) {
    return false;
  }
  throw new Error(`Invalid boolean value: ${text}`);
}

// info 类型化文本解析
function parseByType(type: SettingType, text: string): unknown {
  switch (type) {
    case 'boolean':
      return parseBoolean(text);
    case 'number': {
      const parsed = Number(text.trim());
      if (Number.isNaN(parsed)) {
        throw new Error(`Invalid number value: ${text}`);
      }
      return parsed;
    }
    case 'array':
    case 'record':
      return JSON.parse(text) as unknown;
    case 'enum':
    case 'string':
      return text;
    default:
      return text;
  }
}

// info 构建句柄
function buildHandle(definition: SettingDefinition): SettingHandle {
  return {
    id: definition.id,
    segments: definition.id.split('.'),
    definition,
    get default() {
      return cloneValue(definition.default);
    },
    type: definition.type,
    enumValues: definition.enumValues ?? [],
    isCredential: definition.credential === true,
    parse: (text: string) => prepareSettingValue(definition, parseByType(definition.type, text)),
  };
}

// info 注册设置项（重复 id 抛错）
export function registerSetting(definition: SettingDefinition): SettingHandle {
  if (byId.has(definition.id)) {
    throw new Error(`Duplicate setting id: ${definition.id}`);
  }
  const handle = buildHandle(definition);
  byId.set(definition.id, handle);
  ordered.push(handle);
  return handle;
}

// info 按声明顺序返回全部句柄
export function allSettings(): readonly SettingHandle[] {
  return ordered;
}

// info 按 id 查询句柄
export function lookupSetting(id: string): SettingHandle | undefined {
  return byId.get(id);
}

// info 清空注册表（测试用）
export function clearSettingsForTests(): void {
  byId.clear();
  ordered.length = 0;
}

// info 设置值格式化（credential 非空脱敏，undefined/null → null）
export function formatSettingValue(handle: SettingHandle, value: unknown): string {
  if (value === undefined || value === null) {
    return 'null';
  }
  if (handle.isCredential) {
    const text = String(value);
    return text.length > 0 ? '<redacted>' : '';
  }
  if (typeof value === 'boolean' || typeof value === 'number') {
    return String(value);
  }
  if (typeof value === 'string') {
    return value;
  }
  return JSON.stringify(value);
}
