// info ACP 配置项派生：从 config options 中按 category/id 查找并派生 select 型选项（model/mode/thought_level）
// info 兼容 camelCase（currentValue/type）与 snake_case（current_value/option_type）两种 wire 形状

// info 配置候选项 DTO
export interface AcpConfigSelectOptionDto {
  // info 取值
  value: string;
  // info 展示名（name 优先，label 回退）
  name?: string | null;
  // info 展示名备选
  label?: string | null;
  // info 说明
  description?: string | null;
}

// info 配置项 DTO
export interface AcpConfigOptionDto {
  // info id
  id: string;
  // info 分类
  category?: string | null;
  // info 类型（type 或 option_type）
  type?: string | null;
  // info 类型备选
  option_type?: string | null;
  // info 当前值（snake）
  current_value?: string | null;
  // info 当前值（camel）
  currentValue?: string | null;
  // info 候选项
  options?: AcpConfigSelectOptionDto[] | null;
}

// info 派生候选项
export interface AcpDerivedSelectOption {
  // info 取值
  value: string;
  // info 展示名
  label: string;
  // info 说明
  description?: string | null;
}

// info 派生选项
export interface AcpDerivedOption {
  // info id
  id: string;
  // info 分类
  category: string;
  // info 当前值
  currentValue: string | null;
  // info 候选项
  options: AcpDerivedSelectOption[];
}

// info 候选项展示名（name 优先，label 回退，value 兜底）
function optionLabel(option: AcpConfigSelectOptionDto): string {
  return option.name || option.label || option.value;
}

// info 取配置项类型（type 或 option_type）
function optionType(option: AcpConfigOptionDto): string | null | undefined {
  return option.option_type ?? option.type;
}

// info 取配置项当前值（兼容两种命名）
export function getOptionCurrentValue(option: AcpConfigOptionDto | null | undefined): string | null {
  return option?.current_value ?? option?.currentValue ?? null;
}

// info 查找配置项（category 优先，回退 id 列表）
export function findConfigOption(
  options: AcpConfigOptionDto[] | null | undefined,
  category: string,
  fallbackIds: string[] = [],
): AcpConfigOptionDto | null {
  if (!options?.length) {
    return null;
  }
  return (
    options.find((option) => option.category === category) ||
    options.find((option) => fallbackIds.includes(option.id)) ||
    null
  );
}

// info 派生 select 型选项（类型显式非 select 时返回 null；类型缺失时按 select 处理）
export function deriveSelectOption(
  options: AcpConfigOptionDto[] | null | undefined,
  category: string,
  fallbackIds: string[] = [],
): AcpDerivedOption | null {
  const option = findConfigOption(options, category, fallbackIds);
  if (!option) {
    return null;
  }
  const type = optionType(option);
  if (type !== undefined && type !== null && type !== 'select') {
    return null;
  }
  return {
    id: option.id,
    category,
    currentValue: getOptionCurrentValue(option),
    options: (option.options ?? []).map((choice) => ({
      value: choice.value,
      label: optionLabel(choice),
      description: choice.description,
    })),
  };
}
