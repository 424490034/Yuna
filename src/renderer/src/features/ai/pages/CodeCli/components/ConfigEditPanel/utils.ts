// info 配置编辑面板工具函数（raw JSON 解析）

// info 解析 raw 配置 JSON（空文本返回空对象，非法返回 null）
export function parseRawConfig(raw: string): Record<string, unknown> | null {
  const trimmed = raw.trim();
  if (!trimmed) return {};
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return null;
  } catch {
    return null;
  }
}
