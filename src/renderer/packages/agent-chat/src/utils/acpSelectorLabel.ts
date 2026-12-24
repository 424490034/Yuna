// info 运行时选择器标签组合与模型筛选（由参考 runtimeSelectorOptions 的纯逻辑搬运）
// info thought-level 标签取当前值对应 label；组合标签以中间点连接模型与思考等级

// info 派生配置项（thought_level 等）
export interface AcpDerivedOption {
  // info 配置项 id
  id: string;
  // info 当前值
  currentValue?: string;
  // info 候选项
  options: { value: string; label?: string }[];
}

// info 配置设置状态
export interface AcpConfigSetStatus {
  // info 状态（setting 表示切换中）
  state?: string;
}

// info 模型条目
export interface RuntimeSelectorModel {
  // info 模型 id
  id: string;
  // info 展示名
  label?: string;
  // info 说明
  description?: string;
}

// info 取当前思考等级展示标签
export function getCurrentThoughtLevelLabel(
  thoughtLevel: AcpDerivedOption | null | undefined,
): string {
  if (!thoughtLevel) {
    return '';
  }
  const hit = thoughtLevel.options.find((item) => item.value === thoughtLevel.currentValue);
  return hit?.label || thoughtLevel.currentValue || '';
}

// info 组合模型 + 思考等级标签（中间点连接）
export function composeRuntimeSelectorLabel(input: {
  modelLabel: string;
  thoughtLevel?: AcpDerivedOption | null;
}): string {
  const thoughtLabel = getCurrentThoughtLevelLabel(input.thoughtLevel);
  if (!thoughtLabel) {
    return input.modelLabel;
  }
  return `${input.modelLabel} \u00b7 ${thoughtLabel}`;
}

// info 是否处于配置切换中
export function isConfigSetting(setStatus?: AcpConfigSetStatus): boolean {
  return setStatus?.state === 'setting';
}

// info 模型是否匹配关键字（大小写不敏感，匹配 label 或 id）
export function matchesModelQuery(model: RuntimeSelectorModel, keyword: string): boolean {
  return (model.label || model.id).toLowerCase().includes(keyword);
}

// info 按关键字筛选模型（空关键字返回原列表）
export function filterModels(
  models: readonly RuntimeSelectorModel[],
  query: string,
): RuntimeSelectorModel[] {
  const keyword = query.trim().toLowerCase();
  if (!keyword) {
    return [...models];
  }
  return models.filter((model) => matchesModelQuery(model, keyword));
}
