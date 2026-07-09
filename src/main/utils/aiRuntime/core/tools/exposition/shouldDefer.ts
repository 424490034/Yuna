import type { ToolEntry, DeferContext } from '../types';

// info 延迟决策常量
// info 延迟阈值：context window 的 10%
const DEFER_THRESHOLD_PCT = 10;
// info 兜底上下文窗口大小（Token 数）
const FALLBACK_CONTEXT_WINDOW = 32_000;
// info 粗略 Token 换算：约 4 个字符 ≈ 1 Token
const CHARS_PER_TOKEN = 4;
// info 低于此值的 auto 候选工具数量不值得延迟
const MIN_AUTO_DEFER_COUNT = 5;
// info meta-tools 固定开销 Token 数阈值
const META_TOOLS_OVERHEAD_TOKENS = 500;

// info Token 预算驱动的延迟决策
// info 根据候选工具的总 Token 开销与 context window 的关系，决定是否延迟
// info 三个条件全部满足才触发延迟：
// info   1. auto 候选工具的总 Token 开销 > context window 的 10%
// info   2. auto 候选工具数量 >= 5
// info   3. 总 Token 开销 > 500（meta-tools 固定开销阈值）
// info 返回需要延迟的工具名称集合
export function shouldDefer(ctx: DeferContext): Set<string> {
  const { autoCandidates, contextWindow } = ctx;

  // info always 类工具始终延迟
  const alwaysDefer = autoCandidates.filter((e) => e.defer === 'always');
  // info auto 类工具由预算决策
  const autoCandidatesOnly = autoCandidates.filter((e) => e.defer === 'auto');

  const deferredNames = new Set(alwaysDefer.map((e) => e.name));

  // info 没有 auto 候选工具，直接返回
  if (autoCandidatesOnly.length === 0) {
    return deferredNames;
  }

  // info 计算延迟的 Token 开销
  const window = contextWindow || FALLBACK_CONTEXT_WINDOW;

  const autoCost = autoCandidatesOnly.reduce((sum, entry) => {
    // info 估算工具描述的 Token 开销
    const toolStr = `${entry.name}${entry.description}${estimateToolSchemaTokens(entry)}`;
    return sum + Math.ceil(toolStr.length / CHARS_PER_TOKEN);
  }, 0);

  const threshold = Math.floor((window * DEFER_THRESHOLD_PCT) / 100);

  // info 三个条件全部满足才延迟
  if (
    autoCost > threshold &&
    autoCandidatesOnly.length >= MIN_AUTO_DEFER_COUNT &&
    autoCost > META_TOOLS_OVERHEAD_TOKENS
  ) {
    for (const entry of autoCandidatesOnly) {
      deferredNames.add(entry.name);
    }
  }

  return deferredNames;
}

// info 估算工具 schema 的字符串长度（用于 Token 估算）
function estimateToolSchemaTokens(entry: ToolEntry): string {
  try {
    // info 尝试从 tool.inputSchema 获取 schema 描述
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const tool = entry.tool as any;
    if (tool?.inputSchema) {
      return JSON.stringify(tool.inputSchema);
    }
  } catch {
    // info 获取失败则忽略
  }
  return '';
}
