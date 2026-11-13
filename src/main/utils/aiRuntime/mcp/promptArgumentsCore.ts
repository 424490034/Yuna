// info MCP 提示模板参数映射核心：把用户键入的 token 归一为 prompts/get 的 arguments 表

/** 提示模板声明参数（映射所需的最小字段） */
export interface PromptArgumentDecl {
  // info 参数名
  name: string;
  // info 参数描述
  description?: string;
  // info 是否必填
  required?: boolean;
}

/** 拆分 token 为具名参数与位置参数（等号在首位视为位置参数） */
function splitTokens(tokens: readonly string[]): {
  named: Record<string, string>;
  positional: string[];
} {
  const named: Record<string, string> = Object.create(null) as Record<string, string>;
  const positional: string[] = [];
  for (const token of tokens) {
    const eqIndex = token.indexOf('=');
    if (eqIndex > 0) {
      named[token.slice(0, eqIndex)] = token.slice(eqIndex + 1);
    } else if (token) {
      positional.push(token);
    }
  }
  return { named, positional };
}

/** 把位置 token 依次填入尚未占用的声明参数槽位；多余 token 丢弃 */
function fillPositional(
  declared: readonly PromptArgumentDecl[] | undefined,
  named: Record<string, string>,
  positional: readonly string[],
): void {
  const slots = (declared ?? []).map((argument) => argument.name);
  let slot = 0;
  for (const value of positional) {
    let name = slots[slot];
    while (name !== undefined && Object.prototype.hasOwnProperty.call(named, name)) {
      slot += 1;
      name = slots[slot];
    }
    if (name === undefined) {
      break;
    }
    named[name] = value;
    slot += 1;
  }
}

/**
 * 从用户键入 token 构建提示模板参数。
 * key=value 落入自身名称，剩余位置 token 按声明顺序填充未占用名称。
 */
export function mapPromptArguments(
  declared: readonly PromptArgumentDecl[] | undefined,
  tokens: readonly string[],
): Record<string, string> {
  const { named, positional } = splitTokens(tokens);
  fillPositional(declared, named, positional);
  return { ...named };
}

/**
 * 合并显式参数与 token。
 * 显式参数优先；token 中的具名键不覆盖显式参数，位置 token 继续填充空闲声明槽位。
 */
export function resolvePromptArguments(
  declared: readonly PromptArgumentDecl[] | undefined,
  explicit: Record<string, string> | undefined,
  tokens: readonly string[] | undefined,
): Record<string, string> {
  const merged: Record<string, string> = Object.create(null) as Record<string, string>;
  for (const [key, value] of Object.entries(explicit ?? {})) {
    merged[key] = value;
  }
  const { named, positional } = splitTokens(tokens ?? []);
  for (const [key, value] of Object.entries(named)) {
    if (!Object.prototype.hasOwnProperty.call(merged, key)) {
      merged[key] = value;
    }
  }
  fillPositional(declared, merged, positional);
  return { ...merged };
}
