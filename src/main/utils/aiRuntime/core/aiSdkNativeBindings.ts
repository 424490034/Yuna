// info AI SDK 原生绑定 — 规范化参数 key 到 AI SDK ImageModelV3CallOptions 字段
// info 渲染层发送统一的 paramValues，splitParamValues 按此表分区：
// info   - 命中此表的 → AI SDK 结构化字段（应用 map 一次）
// info   - 未命中的 → vendor bag（WireProfile 引擎消费）
// info 注意：numImages→n 是唯一改名，aspectRatio 携带 ASPECT_X_Y→X:Y 归一化

// info 规范参数 key（受 AiSdk 原生 ImageModelV3CallOptions 支持的字段集合）
export type CanonicalParamKey =
  | 'numImages'
  | 'size'
  | 'seed'
  | 'aspectRatio'
  | string;

// info 原生绑定描述：option 字段名 + 可选 wire 归一化函数
export interface NativeBinding {
  // info AI SDK 结构化字段名（如 numImages→n）
  readonly option: string;
  // info 可选的 wire 归一化函数（在 split 阶段应用一次）
  readonly map?: (value: unknown) => unknown;
}

// info 将 ASPECT_X_Y 枚举（或已规范化的 X:Y）归一化为 ${number}:${number} 形态
// info 空值/不匹配 → undefined（字段被省略）
// info 幂等：X:Y → X:Y，emitter 可安全重复应用
export function normalizeAspectRatio(value: string | undefined): string | undefined {
  // info 空值直接返回 undefined
  if (!value) return undefined;
  // info 去除 ASPECT_ 前缀，将下划线替换为冒号
  const stripped = value.replace(/^ASPECT_/i, '').replace('_', ':');
  // info 仅匹配 ${number}:${number}（支持小数），其他返回 undefined
  return /^\d+(?:\.\d+)?:\d+(?:\.\d+)?$/.test(stripped) ? stripped : undefined;
}

// info AI SDK 原生 ImageModelV3CallOptions 字段绑定表
// info 仅 n / size / seed / aspectRatio 是真正的 AI SDK 类型化选项
// info 其他参数（negativePrompt/numInferenceSteps/guidanceScale/quality/...）走 providerOptions
export const AI_SDK_NATIVE_BINDINGS = {
  // info numImages → n（唯一改名）
  numImages: { option: 'n' },
  // info size 保留原名
  size: { option: 'size' },
  // info seed 保留原名
  seed: { option: 'seed' },
  // info aspectRatio 携带 map（ASPECT_X_Y → X:Y）
  aspectRatio: {
    option: 'aspectRatio',
    map: (v: unknown) => normalizeAspectRatio(typeof v === 'string' ? v : undefined),
  },
} as const satisfies Partial<Record<CanonicalParamKey, NativeBinding>>;

// info 按 key 查找原生绑定，未命中返回 undefined（vendor-bag 参数）
export function nativeBindingFor(key: string): NativeBinding | undefined {
  return (AI_SDK_NATIVE_BINDINGS as Record<string, NativeBinding | undefined>)[key];
}
