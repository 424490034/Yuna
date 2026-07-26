// info 本地工具终端失败的结果分类
// info 进程本地的可信来源标记，避免 provider / MCP 工具伪造 JSON 形态以终止循环
// info WeakSet 品牌标记不进入 wire shape，外部输出无法通过匹配 JSON 来伪造

// info 终端工具失败描述
export interface TerminalToolFailure {
  // info 错误信息
  error: string;
  // info 用户可见消息（可选）
  userMessage?: string;
  // info i18n 键（可选）
  i18nKey?: string;
}

// info 进程本地品牌标记集合（按对象身份）
const trustedTerminalFailures = new WeakSet<object>();

// info 终端失败输出的形态
type TerminalFailureOutput = {
  // info 终端标记（必须为 true）
  terminal: true;
  // info 不可重试标记（必须为 false）
  retryable: false;
  // info 错误信息
  error: string;
  // info 用户可见消息（可选）
  userMessage?: unknown;
  // info i18n 键（可选）
  i18nKey?: unknown;
};

// info 类型守卫：判定输出是否为终端失败形态
function isTerminalFailureOutput(
  output: unknown,
): output is TerminalFailureOutput {
  if (typeof output !== 'object' || output === null || Array.isArray(output)) {
    return false;
  }

  const candidate = output as Record<string, unknown>;

  return (
    candidate.terminal === true &&
    candidate.retryable === false &&
    typeof candidate.error === 'string'
  );
}

// info 标记可信本地工具的终端失败输出
// info 保留输出身份，仅当形态匹配时打品牌
export function markTrustedLocalToolTerminalFailure<T>(output: T): T {
  if (isTerminalFailureOutput(output)) {
    trustedTerminalFailures.add(output);
  }

  return output;
}

// info 获取可信本地工具的终端失败信息
// info 必须同时满足：形态匹配 + 已打品牌（防止外部伪造）
export function getTrustedLocalToolTerminalFailure(
  output: unknown,
): TerminalToolFailure | undefined {
  if (!isTerminalFailureOutput(output)) return undefined;
  if (!trustedTerminalFailures.has(output)) return undefined;

  return {
    error: output.error,
    ...(typeof output.userMessage === 'string' && { userMessage: output.userMessage }),
    ...(typeof output.i18nKey === 'string' && { i18nKey: output.i18nKey }),
  };
}
