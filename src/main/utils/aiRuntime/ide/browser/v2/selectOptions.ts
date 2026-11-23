// info Browser Relay v2 下拉选项：归一化模型入参并在选项列表上计算命中序号
// info 本文件为纯逻辑，不访问页面与扩展，主进程与扩展可共用同一套匹配规则

/** 模型提交的单个选择项：字符串按 value 再按 label 匹配 */
export type SelectOptionInput = string | { label: string } | { value: string } | { index: number };

/** 归一化后的选择项：匹配规则固定，便于线上传输与页面侧复用 */
export type SelectOptionChoice =
  | { kind: 'string' | 'label' | 'value'; value: string }
  | { kind: 'index'; value: number };

/** 页面内下拉选项的描述 */
export interface SelectOptionDescriptor {
  /** 零基序号 */
  index: number;
  /** 选项文案 */
  label: string;
  /** 选项值 */
  value: string;
  /** 是否禁用 */
  disabled?: boolean;
}

/** 匹配计划：命中的序号与未命中的原始写法 */
export interface SelectPlan {
  /** 需要选中的零基序号 */
  indices: number[];
  /** 未命中的选择项 */
  missing: string[];
}

/** 读取对象字段 */
function readRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}

/** 判断单个选择项是否为合法写法 */
export function isSelectOptionInput(value: unknown): value is SelectOptionInput {
  if (typeof value === 'string') {
    return true;
  }
  const record = readRecord(value);
  if (!record) {
    return false;
  }
  const keys = Object.keys(record);
  if (keys.length !== 1) {
    return false;
  }
  if (keys[0] === 'label') {
    return typeof record.label === 'string';
  }
  if (keys[0] === 'value') {
    return typeof record.value === 'string';
  }
  if (keys[0] === 'index') {
    return typeof record.index === 'number' && Number.isInteger(record.index) && record.index >= 0;
  }
  return false;
}

/** 归一化选择项，非法写法直接抛错 */
export function normalizeSelectOptions(values: readonly unknown[]): SelectOptionChoice[] {
  return values.map((value) => {
    if (typeof value === 'string') {
      return { kind: 'string', value };
    }
    const record = readRecord(value);
    if (record) {
      const keys = Object.keys(record);
      if (keys.length === 1 && keys[0] === 'label' && typeof record.label === 'string') {
        return { kind: 'label', value: record.label };
      }
      if (keys.length === 1 && keys[0] === 'value' && typeof record.value === 'string') {
        return { kind: 'value', value: record.value };
      }
      if (
        keys.length === 1 &&
        keys[0] === 'index' &&
        typeof record.index === 'number' &&
        Number.isInteger(record.index) &&
        record.index >= 0
      ) {
        return { kind: 'index', value: record.index };
      }
    }
    throw new Error('select() 接受字符串、{label: string}、{value: string} 或 {index: 非负整数}');
  });
}

/** 判断选项是否匹配单个选择项 */
function matchesChoice(choice: SelectOptionChoice, option: SelectOptionDescriptor): boolean {
  if (option.disabled === true) {
    return false;
  }
  switch (choice.kind) {
    case 'index':
      return option.index === choice.value;
    case 'label':
      return option.label === choice.value;
    case 'value':
      return option.value === choice.value;
    case 'string':
      return option.value === choice.value || option.label === choice.value;
  }
}

/** 在选项列表中找到首个命中序号，未命中返回 -1 */
function findOptionIndex(
  choice: SelectOptionChoice,
  options: readonly SelectOptionDescriptor[],
): number {
  for (const option of options) {
    if (matchesChoice(choice, option)) {
      return option.index;
    }
  }
  return -1;
}

/** 把选择项还原为便于回读的写法 */
export function describeSelectChoice(choice: SelectOptionChoice): string {
  return choice.kind === 'index' ? `#${choice.value}` : JSON.stringify(choice.value);
}

/**
 * 计算下拉选项的选中计划。
 * @param choices 归一化后的选择项
 * @param options 页面内的选项描述
 * @param multiple 是否多选
 */
export function planSelectOptions(
  choices: readonly SelectOptionChoice[],
  options: readonly SelectOptionDescriptor[],
  multiple: boolean,
): SelectPlan {
  const indices: number[] = [];
  const missing: string[] = [];
  for (const choice of choices) {
    const index = findOptionIndex(choice, options);
    if (index < 0) {
      missing.push(describeSelectChoice(choice));
      continue;
    }
    if (multiple) {
      if (!indices.includes(index)) {
        indices.push(index);
      }
    } else if (indices.length === 0) {
      indices.push(index);
    }
  }
  return { indices, missing };
}
