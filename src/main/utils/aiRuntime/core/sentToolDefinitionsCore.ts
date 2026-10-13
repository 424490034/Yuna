/**
 * sentToolDefinitionsCore — 已发送工具定义记账。
 *
 * 记住每个工具最后一次发到线上的 wire 定义；当某工具「仍被声明但本轮不活跃」时，
 * 用与上一轮字节相同的定义重新声明，避免因定义漂移击穿提示前缀缓存。
 */

/** 具名 wire 工具最小形状（仅要求携带 name，其余字段原样保留） */
export interface NamedWireTool {
  name: string;
}

/**
 * 按工具名记住最后发送的 wire 定义。
 * 使用同一实例跨越多次请求，即可在后续轮次取回历史定义。
 */
export class SentToolDefinitions<T extends NamedWireTool> {
  // info 工具名 → 最后发送的 wire 定义
  private readonly byName = new Map<string, T>();

  // info 记录一次请求即将发送的工具定义（同名以最新为准）
  record(tools: readonly T[]): void {
    for (const tool of tools) {
      this.byName.set(tool.name, tool);
    }
  }

  /**
   * 返回「声明列表中仍在、但 active 中已不活跃」的工具历史定义；
   * 从未发送过同名工具的定义被跳过（provider 侧会将其从声明中移除）。
   * 无命中时返回 undefined。
   */
  inactiveFor(declared: readonly string[] | undefined, active: readonly T[]): T[] | undefined {
    if (!declared) return undefined;
    const activeNames = new Set(active.map((tool) => tool.name));
    const inactive: T[] = [];
    for (const name of declared) {
      if (activeNames.has(name)) continue;
      const tool = this.byName.get(name);
      if (tool) inactive.push(tool);
    }
    return inactive.length > 0 ? inactive : undefined;
  }
}

// info 从消息序列倒序取出最近一次助手消息声明的工具名列表（无则 undefined）
export function findDeclaredToolNames(
  messages: ReadonlyArray<{ role?: string; requestControls?: { tools?: { declared?: readonly string[] } } }>,
): readonly string[] | undefined {
  for (let index = messages.length - 1; index >= 0; index--) {
    const message = messages[index];
    if (message?.role === 'assistant' && message.requestControls?.tools) {
      return message.requestControls.tools.declared;
    }
  }
  return undefined;
}
