// info 配置编辑弹窗工具函数（raw JSON 解析 + 弹出层挂载辅助）

// info 解析 raw 配置 JSON（空文本返回空对象，非法或非对象返回 null）
export function parseRawConfig(raw: string): Record<string, unknown> | null {
  // info 去除首尾空白
  const trimmed = raw.trim();
  if (!trimmed) return {};
  try {
    // info 尝试 JSON 解析
    const parsed = JSON.parse(trimmed) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return null;
  } catch {
    return null;
  }
}

// info 弹出层挂载辅助（下拉/浮层挂到触发节点父级，避免独立窗口下被遮挡）
export function getPopupContainerOfTrigger(trigger: HTMLElement): HTMLElement {
  return trigger.parentElement ?? trigger;
}
