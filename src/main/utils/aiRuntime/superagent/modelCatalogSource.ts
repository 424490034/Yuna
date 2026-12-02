// info Super-agent 模型目录源：与 IDE 设置 models 域同源（entries + enabledIds 过滤）
// info 面板路由与执行器工具共用同一读取实现，保证两侧看到的目录一致

import type { ModelCatalogItemDto } from '../../../../shared/ide/superagent/dto';
import { readIdeSettingsFromDisk } from '../../nodeServer/server/ideAsync/settingsRpc';

/**
 * 从 IDE 设置落盘数据读取模型目录。
 * @returns 目录条目（设置未就绪/损坏时为空数组，不伪造条目）
 */
export function readIdeModelCatalogItems(): ModelCatalogItemDto[] {
  let settings: Record<string, unknown> | undefined;
  try {
    settings = readIdeSettingsFromDisk();
  } catch {
    // info 设置未就绪时按空目录处理，不阻断调用方
    return [];
  }
  const models = settings?.models as { entries?: unknown; enabledIds?: unknown } | undefined;
  const entries = Array.isArray(models?.entries) ? (models?.entries as unknown[]) : [];
  const enabledRaw = Array.isArray(models?.enabledIds) ? (models?.enabledIds as unknown[]) : null;
  const enabled = enabledRaw
    ? new Set(enabledRaw.filter((id): id is string => typeof id === 'string'))
    : null;
  const items: ModelCatalogItemDto[] = [];
  for (const entry of entries) {
    if (!entry || typeof entry !== 'object') {
      continue;
    }
    const record = entry as {
      id?: unknown;
      displayName?: unknown;
      requestName?: unknown;
      contextWindowTokens?: unknown;
    };
    const id = typeof record.id === 'string' ? record.id.trim() : '';
    if (!id || (enabled ? !enabled.has(id) : false)) {
      continue;
    }
    items.push({
      id,
      label:
        (typeof record.displayName === 'string' && record.displayName.trim()) ||
        (typeof record.requestName === 'string' && record.requestName.trim()) ||
        id,
      contextWindow:
        typeof record.contextWindowTokens === 'number' && record.contextWindowTokens > 0
          ? record.contextWindowTokens
          : 0,
    });
  }
  return items;
}
