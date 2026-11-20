// info 语音讨论收敛生成：LLM 8 节 Design Brief（复用 prompts 契约）+ 失败静态回退 + 元数据节
// info briefDepsRef 为进程内可注入引用（actions 接线用默认真实现；测试注入 mock）
import type {
  DesignBrief,
  DiscussionDepth,
  DiscussionMessage,
  DiscussionRail,
} from '../../../../../../shared/ide/discussionSettings';
import { parseBriefSections } from '../../../../../../shared/ide/discussionBriefSections';
import {
  buildBriefPrompt,
  buildDiscussionMessages,
  buildDiscussionSystemPrompt,
} from './prompts';

/** LLM 收敛生成超时（毫秒；超时走静态回退保证 endSession 永远产出 brief） */
const BRIEF_TIMEOUT_MS = 30000;

/** 收敛生成依赖（可注入） */
export interface BriefDeps {
  /** 单次生成（默认复用 chat.ts 的 chatDeps generateOnce 形态：system+messages+prompt；abortSignal 透传超时中止） */
  generate?: (params: {
    system: string;
    messages: { role: 'user' | 'assistant'; content: string }[];
    prompt: string;
    abortSignal?: AbortSignal;
  }) => Promise<string>;
}

/** 进程内注入引用（测试替换 generate/workspaceRootOverride；生产保持缺省真实现） */
export const briefDepsRef: {
  /** 测试注入的 generate 覆盖（undefined 时走默认 chatDeps） */
  generateOverride?: BriefDeps['generate'];
  /** 测试注入的工作区根覆盖（undefined 时走默认解析） */
  workspaceRootOverride?: string;
} = {};

/** 解析 Brief Markdown 为 8 节结构并回填'未提取'标注（渲染层 Task 14 亦可直接用 shared 解析器） */
export function parseBriefSectionsInto(markdown: string): ReturnType<typeof parseBriefSections> {
  return parseBriefSections(markdown);
}

/** 讨论消息内容化：剥离 discarded/截断边界后的对话序列（复用 prompts 消息内容化） */
function toLlmMessages(messages: DiscussionMessage[], rail: DiscussionRail): { role: 'user' | 'assistant'; content: string }[] {
  return buildDiscussionMessages(messages, rail) as { role: 'user' | 'assistant'; content: string }[];
}

/** 8 节骨架（静态回退用；标题关键词与 prompts BRIEF_SECTIONS 同契约） */
const FALLBACK_SECTIONS: readonly { title: string; fill?: (rail: DiscussionRail) => string }[] = [
  { title: '1. 目标与边界（Human Frame）', fill: (rail) => (rail.focus ? `- 当前焦点：${rail.focus}` : '未提取') },
  { title: '2. 根问题（Root Question）', fill: (rail) => rail.rootQuestion || '未提取' },
  { title: '3. 用户已明确（User Decisions）', fill: (rail) => (rail.you || '未提取') },
  { title: '4. 当前理解（Current Understanding）', fill: (rail) => (rail.understanding || '未提取') },
  { title: '5. 候选方案（Options）', fill: (rail) => (rail.understanding ? '- ' + rail.understanding : '未提取') },
  { title: '6. 风险与否定项（Risks & Rejected）', fill: () => '未提取' },
  { title: '7. 建议与下一步（Advice & Next Steps）', fill: (rail) => (rail.advice || '未提取') },
  { title: '8. 待澄清（Open Questions）', fill: () => '未提取' },
];

/** 讨论轮次（user 消息数） */
function countTurns(messages: DiscussionMessage[]): number {
  return messages.filter((m) => m.role === 'user').length;
}

/** 秒数格式化 mm:ss */
function formatElapsed(elapsedSec: number): string {
  const mm = Math.floor(elapsedSec / 60);
  const ss = elapsedSec % 60;
  return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
}

/** 静态回退 brief markdown（8 节骨架 + rail 填充 + 元数据节） */
function buildFallbackMarkdown(input: {
  sessionId: string;
  depth: DiscussionDepth;
  elapsedSec: number;
  messages: DiscussionMessage[];
  rail: DiscussionRail;
}): string {
  const sections = FALLBACK_SECTIONS.map((s) => `### ${s.title}\n${s.fill ? s.fill(input.rail) : '未提取'}`);
  return [...sections, buildMetaSection(input)].join('\n\n');
}

/** 元数据节 markdown（brief.markdown 末尾追加；序号 9 避免与骨架第 8 节冲突） */
function buildMetaSection(input: {
  sessionId: string;
  depth: DiscussionDepth;
  elapsedSec: number;
  messages: DiscussionMessage[];
}): string {
  return [
    '### 9. 元数据',
    `- 讨论深度：${input.depth}`,
    `- 讨论轮次：${countTurns(input.messages)}`,
    `- 讨论时长：${formatElapsed(input.elapsedSec)}`,
    `- 会话：${input.sessionId}`,
  ].join('\n');
}

/** 生成 Design Brief（8 节 Markdown；LLM 失败时回退静态摘要 Brief） */
export async function generateBrief(
  input: {
    sessionId: string;
    depth: DiscussionDepth;
    elapsedSec: number;
    messages: DiscussionMessage[];
    rail: DiscussionRail;
    changeCount: number;
  },
  deps?: BriefDeps,
): Promise<DesignBrief> {
  const generate = deps?.generate ?? briefDepsRef.generateOverride ?? defaultGenerate;
  let llmMarkdown = '';
  try {
    const system = buildDiscussionSystemPrompt(input.depth, input.rail);
    const prompt = buildBriefPrompt(input.sessionId, input.depth, input.elapsedSec);
    // info 30s 超时：AbortSignal.timeout 组合信号；信号同步透传 generate 通道，超时/抛错统一走静态回退
    const timeoutSignal = AbortSignal.timeout(BRIEF_TIMEOUT_MS);
    const result = await Promise.race([
      generate({ system, messages: toLlmMessages(input.messages, input.rail), prompt, abortSignal: timeoutSignal }),
      abortReject(timeoutSignal),
    ]);
    llmMarkdown = result ?? '';
  } catch {
    // info LLM 失败/超时：回退静态摘要 brief
  }
  const meta = buildMetaSection(input);
  const markdown = llmMarkdown.trim().length > 0 ? `${llmMarkdown.trim()}\n\n${meta}` : buildFallbackMarkdown(input);
  return {
    sessionId: input.sessionId,
    markdown,
    rootQuestion: input.rail.rootQuestion,
    changeCount: input.changeCount,
    injected: false,
    checkpointPath: '',
  };
}

/** 超时拒绝 promise（与 generate 竞速） */
function abortReject(signal: AbortSignal): Promise<never> {
  return new Promise((_resolve, reject) => {
    if (signal.aborted) {
      reject(new Error('brief-timeout'));
      return;
    }
    signal.addEventListener('abort', () => reject(new Error('brief-timeout')), { once: true });
  });
}

/** 默认生成实现：复用 chatDeps generateOnce（含对话历史与 Rail 尾块的上下文；动态 import 隔离 aiRuntime 重依赖） */
async function defaultGenerate(params: {
  system: string;
  messages: { role: 'user' | 'assistant'; content: string }[];
  prompt: string;
  abortSignal?: AbortSignal;
}): Promise<string> {
  const { defaultDiscussionTurnDeps } = await import('./chatDeps');
  return defaultDiscussionTurnDeps.generateOnce({
    system: params.system,
    prompt: params.prompt,
    messages: params.messages,
    abortSignal: params.abortSignal,
  });
}
