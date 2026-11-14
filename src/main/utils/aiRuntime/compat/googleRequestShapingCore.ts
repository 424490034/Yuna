/**
 * googleRequestShapingCore — Google 请求整形兼容轴纯核心
 *
 * 三轴（均由端点显式声明，缺省全部关闭，线上请求与历史逐位一致）：
 * - omitSampling：请求体不携带 temperature / topP / topK；
 * - pinMaxOutputTokens：输出上限固定为模型声明的最大值；
 * - nativeReplay：回放通道保留原生 provider 元数据（Gemini 思考签名 / 调用 id）。
 *
 * 本模块只产出解析结果与请求体改写，不读写任何外部状态，便于单测覆盖。
 */

/** Google 请求整形能力位（挂在模型能力对象上的可选开关） */
export interface GoogleRequestShapingCapabilities {
  /** 请求体不携带采样参数 */
  googleOmitSampling?: boolean;
  /** 输出上限固定为模型最大值 */
  googlePinMaxOutputTokens?: boolean;
  /** 回放通道保留原生 provider 元数据 */
  googleNativeReplay?: boolean;
}

/** 解析后的三轴开关 */
export interface GoogleRequestShapingAxes {
  /** 是否省略采样参数 */
  omitSampling: boolean;
  /** 是否固定输出上限 */
  pinMaxOutputTokens: boolean;
  /** 是否启用原生回放 */
  nativeReplay: boolean;
}

/** 请求体改写入参 */
export interface GoogleRequestBodyShapingInput {
  /** 原始 Gemini generateContent 请求体 */
  body: Record<string, unknown>;
  /** 三轴开关 */
  axes: GoogleRequestShapingAxes;
  /** 模型声明的输出上限（仅 pin 轴使用） */
  modelMaxOutputTokens?: number;
}

/** 采样参数字段名（omit 轴整体移除） */
const SAMPLING_KEYS = ['temperature', 'topP', 'topK'] as const;

/** 判定普通对象 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * 解析三轴开关：只有显式 true 才开启，缺省/非法值一律保持关闭。
 * @param capabilities 模型能力位
 * @returns 归一化后的三轴开关
 */
export function resolveGoogleRequestShapingAxes(
  capabilities?: GoogleRequestShapingCapabilities,
): GoogleRequestShapingAxes {
  return {
    omitSampling: capabilities?.googleOmitSampling === true,
    pinMaxOutputTokens: capabilities?.googlePinMaxOutputTokens === true,
    nativeReplay: capabilities?.googleNativeReplay === true,
  };
}

/**
 * 是否存在需要改写请求体的轴（nativeReplay 只作用于回放通道，不改请求体）。
 * @param axes 三轴开关
 * @returns true 表示请求体需要改写
 */
export function hasGoogleRequestBodyShaping(
  axes: GoogleRequestShapingAxes,
): boolean {
  return axes.omitSampling || axes.pinMaxOutputTokens;
}

/**
 * 是否启用原生回放（保留 provider 元数据与思考签名）。
 * @param capabilities 模型能力位
 * @returns true 表示启用
 */
export function shouldReplayGoogleNativeContent(
  capabilities?: GoogleRequestShapingCapabilities,
): boolean {
  return capabilities?.googleNativeReplay === true;
}

/**
 * 按三轴改写 Gemini 请求体（不可变）：未命中或无需改动时原样返回同一引用，
 * 调用方可据此跳过序列化开销。
 * @param input 请求体、三轴与模型输出上限
 * @returns 改写后的请求体
 */
export function applyGoogleRequestBodyShaping(
  input: GoogleRequestBodyShapingInput,
): Record<string, unknown> {
  const { body, axes, modelMaxOutputTokens } = input;
  const hasModelMax =
    typeof modelMaxOutputTokens === 'number' &&
    Number.isFinite(modelMaxOutputTokens) &&
    modelMaxOutputTokens > 0;
  const pinMax = axes.pinMaxOutputTokens && hasModelMax;
  if (!axes.omitSampling && !pinMax) {
    return body;
  }

  const generationConfig = isRecord(body.generationConfig)
    ? { ...body.generationConfig }
    : {};
  let changed = false;

  if (axes.omitSampling) {
    for (const key of SAMPLING_KEYS) {
      if (Object.hasOwn(generationConfig, key)) {
        delete generationConfig[key];
        changed = true;
      }
    }
  }

  if (pinMax && generationConfig.maxOutputTokens !== modelMaxOutputTokens) {
    generationConfig.maxOutputTokens = modelMaxOutputTokens;
    changed = true;
  }

  return changed ? { ...body, generationConfig } : body;
}
