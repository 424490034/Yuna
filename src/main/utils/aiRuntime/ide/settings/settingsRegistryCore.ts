// info 设置值守卫（类型判定 / 归一化 / 校验）
import { prepareSettingValue } from './settingsValueGuardCore';

// info 设置项类型
export type SettingType = 'boolean' | 'string' | 'number' | 'enum' | 'array' | 'record';

// info 数组条目封闭词表
export interface SettingArrayItems {
  // info 允许的条目值
  values: readonly string[];
  // info 条目人类可读名称（错误文案使用）
  label: string;
}

// info 环境变量覆盖声明
export interface SettingEnv {
  // info 环境变量名
  name: string;
  // info 自定义解析（返回 undefined 表示未设置）
  parse?: (raw: string) => unknown;
  // info 回退语义：true=仅覆盖默认值；blank=空串也回落配置值
  fallback?: true | 'blank';
}

// info 设置项 UI 元数据（渲染层通用设置面板消费；主进程为唯一真源）
export interface SettingUiMetadata {
  // info 归属标签页
  tab: 'context' | 'prompt';
  // info 分组标题
  group: string;
  // info 标签文案 i18n key
  labelKey: string;
  // info 描述文案 i18n key
  descriptionKey: string;
  // info 组内排序（越小越靠前）
  order?: number;
  // info 编辑器形态
  editor?: 'json' | 'directory-list';
}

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
  // info 数组条目封闭词表（写入拒绝未知条目，加载按非法值处理）
  items?: SettingArrayItems;
  // info 环境变量覆盖（字符串变量名，或带自定义解析与回退语义的声明）
  env?: string | SettingEnv;
  // info 凭证标记（读/导出脱敏）
  credential?: boolean;
  // info 数组跨层合并语义（append=低层在前高层追加；replace=高层整体替换，默认 append）
  merge?: 'append' | 'replace';
  // info UI 元数据（渲染层设置面板消费）
  ui?: SettingUiMetadata;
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
  // info 数组跨层合并语义
  readonly merge: 'append' | 'replace';
  // info UI 元数据
  readonly ui?: SettingUiMetadata;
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
    merge: definition.merge ?? 'append',
    ...(definition.ui ? { ui: definition.ui } : {}),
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

// info 按 UI 标签页筛选句柄（声明顺序，忽略无 ui 元数据项）
export function settingsByTab(tab: SettingUiMetadata['tab']): readonly SettingHandle[] {
  return ordered.filter((handle) => handle.ui?.tab === tab);
}

// info 从注册表注销单个设置（插件停用时回收贡献）
export function unregisterSetting(id: string): boolean {
  const handle = byId.get(id);
  if (!handle) {
    return false;
  }
  byId.delete(id);
  const index = ordered.indexOf(handle);
  if (index >= 0) {
    ordered.splice(index, 1);
  }
  return true;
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
