/**
 * 标识浏览器能力的来源。
 */
export type BrowserCapabilitySource = 'external' | 'builtin' | 'cua';

/**
 * 单个能力适配器的执行结果。
 */
export type BrowserCapabilityAdapterResult =
  | { kind: 'success'; value: unknown }
  | { kind: 'unavailable'; reason: string }
  | { kind: 'business-error'; error: unknown };

/**
 * 单个浏览器能力适配器。
 */
export type BrowserCapabilityAdapter = (
  request: unknown,
) => Promise<BrowserCapabilityAdapterResult>;

/**
 * 浏览器能力路由的输入。
 */
export interface RouteBrowserCapabilityInput {
  request: unknown;
  external: BrowserCapabilityAdapter;
  builtin: BrowserCapabilityAdapter;
  cua: BrowserCapabilityAdapter;
}

/**
 * 浏览器能力路由的结果。
 */
export type RouteBrowserCapabilityResult =
  | { kind: 'success'; source: BrowserCapabilitySource; value: unknown }
  | { kind: 'business-error'; source: BrowserCapabilitySource; error: unknown }
  | {
      kind: 'unavailable';
      reasons: Record<BrowserCapabilitySource, string>;
    };

/**
 * 按外置、内置、CUA 的顺序执行能力，只对能力不可用执行降级。
 */
export async function routeBrowserCapability(
  input: RouteBrowserCapabilityInput,
): Promise<RouteBrowserCapabilityResult> {
  // 按稳定的优先级依次尝试能力适配器。
  const sources: BrowserCapabilitySource[] = ['external', 'builtin', 'cua'];
  // 收集每个能力的不可用原因，供最终错误使用。
  const reasons = {} as Record<BrowserCapabilitySource, string>;

  for (const source of sources) {
    // 执行当前来源对应的能力适配器。
    const result = await input[source](input.request);

    if (result.kind === 'success') {
      return { kind: 'success', source, value: result.value };
    }

    if (result.kind === 'business-error') {
      return { kind: 'business-error', source, error: result.error };
    }

    reasons[source] = result.reason;
  }

  return { kind: 'unavailable', reasons };
}
