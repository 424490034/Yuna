import { resolveEnabledPreludeNames } from './evalMentionablePreludesCore';

// eval prelude 桥函数名，语言侧与宿主侧共用
export const EVAL_PRELUDE_BRIDGE_NAME = '__yuna_prelude__';

// 单个 prelude 能力：语言源码加宿主处理函数
export interface EvalPreludeBinding {
  // 命名空间名称
  name: string;
  // JavaScript 源码
  javascript: string;
  // Python 源码
  python: string;
  // 宿主调用处理函数
  invoke: (parameters: unknown) => Promise<unknown>;
}

// 语言侧期望的桥响应结构
export interface EvalPreludeResponse {
  // 内容列表，保持与工具结果一致
  content: unknown[];
  // 详情，value 为实际返回值
  details: { value: unknown };
}

// prelude 宿主控制面
export interface EvalPreludeHost {
  // 已注册命名空间
  namespaces: readonly string[];
  // 分发一次命名空间调用
  invoke: (namespace: string, parameters: unknown) => Promise<EvalPreludeResponse>;
  // 读取非空 JavaScript 源码
  javascriptSources: () => Array<{ name: string; source: string }>;
  // 读取非空 Python 源码
  pythonSources: () => Array<{ name: string; source: string }>;
}

// 校验绑定列表并建立命名空间索引
function indexBindings(bindings: readonly EvalPreludeBinding[]): Map<string, EvalPreludeBinding> {
  const index = new Map<string, EvalPreludeBinding>();
  for (const binding of bindings) {
    const name = binding.name.trim();
    if (!name) {
      throw new Error('eval prelude name is required');
    }
    if (index.has(name)) {
      throw new Error(`duplicate eval prelude namespace: ${name}`);
    }
    if (typeof binding.invoke !== 'function') {
      throw new Error(`eval prelude ${name} must provide an invoke handler`);
    }
    index.set(name, binding);
  }
  return index;
}

// 收集指定语言的非空源码
function collectSources(
  bindings: readonly EvalPreludeBinding[],
  language: 'javascript' | 'python',
): Array<{ name: string; source: string }> {
  const sources: Array<{ name: string; source: string }> = [];
  for (const binding of bindings) {
    const source = binding[language].trim();
    if (source) {
      sources.push({ name: binding.name, source: binding[language] });
    }
  }
  return sources;
}

// eval prelude 宿主选项
export interface EvalPreludeHostOptions {
  // 显式指定的 prelude 名称（优先于提及解析）
  enabledNames?: readonly string[];
  // 用户 prompt 文本：解析 help://eval/<name> 提及开启对应 prelude
  mentionText?: string;
  // 提及开启 prelude 时的可用性判定
  isAvailable?: (name: string) => boolean;
}

// 按名称过滤绑定
function selectBindings(
  bindings: readonly EvalPreludeBinding[],
  enabledNames: readonly string[],
): EvalPreludeBinding[] {
  const enabled = new Set(enabledNames.map((name) => name.trim()));
  return bindings.filter((binding) => enabled.has(binding.name.trim()));
}

// 创建 eval prelude 宿主，按命名空间分发到对应能力
export function createEvalPreludeHost(
  bindings: readonly EvalPreludeBinding[],
  options: EvalPreludeHostOptions = {},
): EvalPreludeHost {
  const enabledNames = resolveEnabledPreludeNames({
    availableNames: bindings.map((binding) => binding.name),
    mentionText: options.mentionText,
    explicitNames: options.enabledNames,
    isAvailable: options.isAvailable,
  });
  const selected = selectBindings(bindings, enabledNames);
  const index = indexBindings(selected);

  // 分发调用并包装为统一响应
  const invoke = async (namespace: string, parameters: unknown): Promise<EvalPreludeResponse> => {
    const binding = index.get(namespace);
    if (!binding) {
      throw new Error(`unknown eval prelude namespace: ${namespace}`);
    }
    const value = await binding.invoke(parameters);
    return { content: [], details: { value } };
  };

  return {
    namespaces: [...index.keys()],
    invoke,
    javascriptSources: () => collectSources(selected, 'javascript'),
    pythonSources: () => collectSources(selected, 'python'),
  };
}

// 把 prelude 源码合并到用户前置代码之后
export function mergePreludeSources(
  userPrelude: string | undefined,
  sources: readonly { source: string }[],
): string | undefined {
  const parts: string[] = [];
  const user = userPrelude?.trim();
  if (user) {
    parts.push(user);
  }
  for (const entry of sources) {
    const source = entry.source.trim();
    if (source) {
      parts.push(source);
    }
  }
  return parts.length > 0 ? parts.join('\n\n') : undefined;
}
