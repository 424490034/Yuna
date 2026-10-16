// info ACP config options 目录：把 CLI 上报的配置项归一为稳定 DTO 并分类
// info 归一后供渲染层渲染可调参数；model/mode 有专门控件，从通用参数列表中排除
// info 并支持按分类/id 别名从配置项派生模式与模型目录（会话初始化未携带时补齐）

import type { AcpModeInfo, AcpModelInfo } from '../../../shared/types/codeCliAcp';

// info 配置项类型
export type ConfigOptionType = 'select' | 'boolean' | 'string';

// info 配置项候选项
export interface ConfigSelectOption {
  // info 取值
  value: string;
  // info 展示名（CLI 可能用 name 或 label）
  label?: string;
  // info 说明
  description?: string;
}

// info 归一后的配置项
export interface ConfigOption {
  // info 配置项 id
  id: string;
  // info 展示名
  label: string;
  // info 分类（如 model/mode/thought 等；用于专用控件分流）
  category: string;
  // info 类型
  type: ConfigOptionType;
  // info 当前值
  currentValue?: string;
  // info 候选项（select 型）
  options: ConfigSelectOption[];
}

// info model/mode 专用分类（从通用参数列表排除）
const DEDICATED_CATEGORIES = new Set(['model', 'mode']);

// info 模式配置项的 id 别名
const MODE_ID_ALIASES = ['mode', 'modes'];

// info 模型配置项的 id 别名
const MODEL_ID_ALIASES = ['model', 'models'];

// info 从任意对象安全取字符串
function str(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value : undefined;
}

// info 追加一个候选项（有 value 才追加）
function pushOption(target: ConfigSelectOption[], opt: unknown): void {
  if (!opt || typeof opt !== 'object') {
    return;
  }
  const o = opt as Record<string, unknown>;
  const value = str(o.value);
  if (!value) {
    return;
  }
  target.push({
    value,
    label: str(o.name) ?? str(o.label),
    description: str(o.description),
  });
}

// info 归一单个原始配置项
function normalizeOne(raw: unknown): ConfigOption | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const item = raw as Record<string, unknown>;
  const id = str(item.id);
  if (!id) {
    return null;
  }
  const typeRaw = str(item.type) ?? str(item.option_type);
  const type: ConfigOptionType =
    typeRaw === 'boolean' || typeRaw === 'string' ? typeRaw : 'select';
  const optionsRaw = Array.isArray(item.options) ? item.options : [];
  const options: ConfigSelectOption[] = [];
  for (const opt of optionsRaw) {
    // info 分组形态：元素无 value 但有 options 数组，拍平其子选项
    if (opt && typeof opt === 'object' && !str((opt as Record<string, unknown>).value)) {
      const grouped = (opt as Record<string, unknown>).options;
      if (Array.isArray(grouped)) {
        for (const sub of grouped) {
          pushOption(options, sub);
        }
        continue;
      }
    }
    pushOption(options, opt);
  }
  return {
    id,
    label: str(item.name) ?? str(item.label) ?? id,
    category: str(item.category) ?? id,
    type,
    currentValue: str(item.current_value) ?? str(item.currentValue) ?? str(item.selected_value),
    options,
  };
}

// info 归一配置项列表（过滤无效项）
export function normalizeConfigOptions(raw: unknown): ConfigOption[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const out: ConfigOption[] = [];
  for (const item of raw) {
    const normalized = normalizeOne(item);
    if (normalized) {
      out.push(normalized);
    }
  }
  return out;
}

// info 是否为专用控件配置项（model/mode，需从通用参数列表排除）
export function isDedicatedConfigOption(option: ConfigOption): boolean {
  return DEDICATED_CATEGORIES.has(option.category) || DEDICATED_CATEGORIES.has(option.id);
}

// info 过滤出通用可调参数（排除 model/mode 专用项）
export function selectableConfigOptions(options: ConfigOption[]): ConfigOption[] {
  return options.filter((option) => !isDedicatedConfigOption(option));
}

// info 查找 select 配置项：先按分类匹配，再按 id 别名回退
function findSelect(options: ConfigOption[], ids: string[], category: string): ConfigOption | null {
  const byCategory = options.find(
    (option) => option.category.toLowerCase() === category && option.type === 'select',
  );
  if (byCategory) {
    return byCategory;
  }
  const byId = options.find((option) => ids.includes(option.id) && option.type === 'select');
  return byId ?? null;
}

// info 当前值：非空取 currentValue，否则回退首项 id
function resolveCurrent(currentValue: string | undefined, firstId: string | undefined): string | undefined {
  if (currentValue && currentValue !== '') {
    return currentValue;
  }
  return firstId;
}

// info 从配置项派生模式目录（无 mode 选择项或候选项为空时返回空列表）
export function deriveModesFromConfigOptions(options: ConfigOption[]): {
  modes: AcpModeInfo[];
  currentModeId?: string;
} {
  const select = findSelect(options, MODE_ID_ALIASES, 'mode');
  if (!select || select.options.length === 0) {
    return { modes: [] };
  }
  const modes: AcpModeInfo[] = select.options.map((option) => ({
    id: option.value,
    name: option.label ?? option.value,
    available: true,
  }));
  return { modes, currentModeId: resolveCurrent(select.currentValue, modes[0]?.id) };
}

// info 从配置项派生模型目录（无 model 选择项或候选项为空时返回空列表）
export function deriveModelsFromConfigOptions(options: ConfigOption[]): {
  models: AcpModelInfo[];
  currentModelId?: string;
} {
  const select = findSelect(options, MODEL_ID_ALIASES, 'model');
  if (!select || select.options.length === 0) {
    return { models: [] };
  }
  const models: AcpModelInfo[] = select.options.map((option) => ({
    modelId: option.value,
    name: option.label ?? option.value,
  }));
  return { models, currentModelId: resolveCurrent(select.currentValue, models[0]?.modelId) };
}
