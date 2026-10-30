// info 宿主测试用模型目录桩：与 yuna 模型目录保持同一启用/默认模型语义
// info 仅用于 panelEntry 整模块 mock，避免拉入 import.meta.env 依赖

// info 合并启用模型 id：优先保留持久化顺序，再补齐新条目
export function mergeEnabledIdsWithAllModels(
  entries: Array<{ id: string }>,
  preferred?: string[] | null,
): string[] {
  const ids = entries.map((entry) => entry.id);
  const out: string[] = [];
  for (const id of preferred ?? []) {
    if (ids.includes(id) && !out.includes(id)) {
      out.push(id);
    }
  }
  for (const id of ids) {
    if (!out.includes(id)) {
      out.push(id);
    }
  }
  return out;
}

// info 校验默认模型：空值/auto/未启用条目均回退为空
export function coerceDefaultModel(
  defaultModel: string | undefined,
  entries: Array<{ id: string }>,
  enabledIds: string[],
): string {
  const raw = (defaultModel ?? '').trim();
  if (!raw || raw.toLowerCase() === 'auto') {
    return '';
  }
  return entries.some((entry) => entry.id === raw) && enabledIds.includes(raw) ? raw : '';
}

// info 取模型条目所属提供商的请求范式
export function paradigmForModelEntry(
  entry: { providerId: string },
  providers: Array<{ id: string; paradigm?: string }>,
): string | undefined {
  return providers.find((provider) => provider.id === entry.providerId)?.paradigm;
}
