// info 智普 GLM 端点配置
export const ZHIPU_ENDPOINTS = {
  cn: 'https://open.bigmodel.cn/api/paas/v4',
  global: 'https://api.z.ai/api/paas/v4',
  'coding-cn': 'https://open.bigmodel.cn/api/coding/paas/v4',
  'coding-global': 'https://api.z.ai/api/coding/paas/v4',
} as const;

// info 智普端点类型
export type ZhipuEndpoint = keyof typeof ZHIPU_ENDPOINTS;

// info 默认端点：中国端点
export const ZHIPU_DEFAULT_ENDPOINT: ZhipuEndpoint = 'cn';

// info 默认模型 ID
export const ZHIPU_DEFAULT_MODEL_ID = 'glm-4.7';

// info 智普模型列表
export const ZHIPU_MODELS = [
  { id: 'glm-5', name: 'GLM-5' },
  { id: 'glm-4.7', name: 'GLM-4.7' },
  { id: 'glm-4.7-flash', name: 'GLM-4.7 Flash' },
  { id: 'glm-4.7-flashx', name: 'GLM-4.7 FlashX' },
] as const;

// info 智普模型 ID 类型
export type ZhipuModelId = (typeof ZHIPU_MODELS)[number]['id'];

// info 根据端点类型解析智普 API 基础地址
export function resolveZhipuBaseUrl(endpoint?: string): string {
  const key = (endpoint?.trim() || ZHIPU_DEFAULT_ENDPOINT) as ZhipuEndpoint;
  return ZHIPU_ENDPOINTS[key] || ZHIPU_ENDPOINTS[ZHIPU_DEFAULT_ENDPOINT];
}

// info 根据包月套餐开关自动选择端点
// 开启包月套餐：使用 coding 端点（coding-cn 或 coding-global）
// 关闭包月套餐：使用标准端点（cn 或 global）
export function resolveZhipuEndpointByCodingPlan(
  codingPlan: boolean,
  preferGlobal?: boolean,
): ZhipuEndpoint {
  if (codingPlan) {
    return preferGlobal ? 'coding-global' : 'coding-cn';
  }
  return preferGlobal ? 'global' : 'cn';
}

// info 获取智普模型选项列表（用于前端 Select 组件）
export function getZhipuModelOptions(): Array<{ label: string; value: string }> {
  return ZHIPU_MODELS.map((model) => ({
    label: model.name,
    value: model.id,
  }));
}

// info 获取智普端点选项列表（用于前端 Select 组件）
export function getZhipuEndpointOptions(): Array<{
  label: string;
  value: ZhipuEndpoint;
}> {
  return [
    { label: '中国端点', value: 'cn' },
    { label: '全球端点', value: 'global' },
    { label: '编程中国端点', value: 'coding-cn' },
    { label: '编程全球端点', value: 'coding-global' },
  ];
}
