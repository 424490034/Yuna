/**
 * 本地模型按模式设置的纯逻辑：模式标签、内置采样与覆盖解析。
 *
 * 模式级覆盖仅作用于 re / adventure / writing / coding 四个非 Chat 模式。
 */
import type {
  LocalLlmAppMode,
  LocalLlmChatRequest,
  LocalLlmLoadPreset,
  LocalLlmModeDefaults,
  LocalLlmModeSampling,
} from './contracts';

// 递归按键名排序后的 JSON 字符串，用于比较两份加载预设
function stableStringify(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) => {
    if (item && typeof item === 'object' && !Array.isArray(item)) {
      const record = item as Record<string, unknown>;
      return Object.fromEntries(Object.keys(record).sort().map((key) => [key, record[key]]));
    }
    return item;
  });
}

// 两份加载预设是否等价（字段顺序无关）
export function sameLoadPreset(a: LocalLlmLoadPreset, b: LocalLlmLoadPreset): boolean {
  return stableStringify(a) === stableStringify(b);
}

// 模式显示名称
export const LOCAL_LLM_MODE_LABELS: Record<LocalLlmAppMode, string> = {
  re: 'Reverse engineering',
  adventure: 'Adventure',
  writing: 'Writing',
  coding: 'Coding',
};

// 默认采样值（模式未自定义时的基础值）
export const LOCAL_LLM_DEFAULT_SAMPLING: Required<LocalLlmModeSampling> = {
  temperature: 0.8,
  top_p: 0.95,
  top_k: 40,
  min_p: 0.05,
  repeat_penalty: 1.1,
  presence_penalty: 0,
  frequency_penalty: 0,
  max_tokens: 0,
  seed: 0,
};

// 生成某模式的内置采样（未写 max_tokens / seed 时不使用这两个字段）
export function builtInModeSampling(mode: LocalLlmAppMode): LocalLlmModeSampling {
  if (mode === 're') {
    return {
      temperature: 0.6,
      top_p: 0.95,
      top_k: 20,
      min_p: 0,
      repeat_penalty: 1,
      presence_penalty: 0,
      frequency_penalty: 0,
    };
  }
  if (mode === 'writing') {
    return {
      temperature: 0.9,
      top_p: 1,
      top_k: 0,
      min_p: 0.05,
      repeat_penalty: 1,
      presence_penalty: 0,
      frequency_penalty: 0,
    };
  }
  return {
    temperature: LOCAL_LLM_DEFAULT_SAMPLING.temperature,
    top_p: LOCAL_LLM_DEFAULT_SAMPLING.top_p,
    top_k: LOCAL_LLM_DEFAULT_SAMPLING.top_k,
    min_p: LOCAL_LLM_DEFAULT_SAMPLING.min_p,
    repeat_penalty: LOCAL_LLM_DEFAULT_SAMPLING.repeat_penalty,
    presence_penalty: LOCAL_LLM_DEFAULT_SAMPLING.presence_penalty,
    frequency_penalty: LOCAL_LLM_DEFAULT_SAMPLING.frequency_penalty,
  };
}

// 取某模式的生效采样：模式自定义优先，否则内置
export function resolveModeSampling(
  modes: Partial<Record<LocalLlmAppMode, LocalLlmModeDefaults>> | undefined,
  mode: LocalLlmAppMode,
): LocalLlmModeSampling {
  const own = modes?.[mode]?.sampling;
  return own ? { ...own } : builtInModeSampling(mode);
}

// 取某模式的生效加载设置：模式自定义优先，否则模型默认
export function resolveModeLoad(
  base: LocalLlmLoadPreset,
  modes: Partial<Record<LocalLlmAppMode, LocalLlmModeDefaults>> | undefined,
  mode: LocalLlmAppMode,
): LocalLlmLoadPreset {
  const own = modes?.[mode]?.load;
  return own ? { ...own } : { ...base };
}

// 取某模式附加的系统提示词
export function modePromptExtra(
  modes: Partial<Record<LocalLlmAppMode, LocalLlmModeDefaults>> | undefined,
  mode: LocalLlmAppMode,
): string {
  return modes?.[mode]?.systemPrompt.trim() ?? '';
}

// 把模式附加提示词拼在内置提示词之后
export function withPromptExtra(builtIn: string, extra: string | undefined): string {
  return extra?.trim() ? `${builtIn}\n\n${extra.trim()}` : builtIn;
}

// 是否没有任何覆盖内容（用于决定是否保存空条目）
export function modeDefaultsEmpty(defaults: LocalLlmModeDefaults | null | undefined): boolean {
  return (
    !defaults ||
    (defaults.load === null && defaults.sampling === null && defaults.systemPrompt.trim() === '')
  );
}

// 生成模式采样对应的对话请求字段（未显式设置的字段省略；max_tokens 为 0 时不写上限）
export function modeSamplingRequestFields(
  sampling: LocalLlmModeSampling,
  defaults: { maxTokens?: number; seed?: number } = {},
): Partial<LocalLlmChatRequest> {
  const out: Partial<LocalLlmChatRequest> = {};
  if (sampling.temperature !== undefined) out.temperature = sampling.temperature;
  if (sampling.top_p !== undefined) out.top_p = sampling.top_p;
  if (sampling.top_k !== undefined) out.top_k = sampling.top_k;
  if (sampling.min_p !== undefined) out.min_p = sampling.min_p;
  if (sampling.repeat_penalty !== undefined) out.repeat_penalty = sampling.repeat_penalty;
  if (sampling.presence_penalty !== undefined) out.presence_penalty = sampling.presence_penalty;
  if (sampling.frequency_penalty !== undefined) out.frequency_penalty = sampling.frequency_penalty;
  if (sampling.max_tokens !== undefined && sampling.max_tokens > 0) {
    out.max_tokens = Math.trunc(sampling.max_tokens);
  } else if (sampling.max_tokens === undefined && defaults.maxTokens !== undefined && defaults.maxTokens > 0) {
    out.max_tokens = Math.trunc(defaults.maxTokens);
  }
  if (sampling.seed !== undefined && sampling.seed >= 0) {
    out.seed = Math.trunc(sampling.seed);
  } else if (defaults.seed !== undefined) {
    out.seed = Math.trunc(defaults.seed);
  }
  return out;
}
