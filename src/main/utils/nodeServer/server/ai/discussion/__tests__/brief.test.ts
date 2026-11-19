/**
 * brief 单元测试（task 8：收敛生成 + 解析，注入 mock generate 不触网）
 *
 * @jest-environment node
 *
 * 覆盖简报要求的用例面：
 * - 正常生成：mock generate 返回 8 节 markdown → brief.markdown 含之 + 元数据节追加
 * - generate 抛错 → 静态回退（含 rail 内容填充）
 * - generate 空返回 → 同样走静态回退（保证 endSession 永远产出 brief）
 * - buildBriefPrompt 被 BriefDeps 默认实现使用（断言 generate 收到的 prompt 含 sessionId/depth）
 * - 元数据节：讨论轮次 = user 消息数、时长 mm:ss 格式
 */

import type { DiscussionMessage, DiscussionRail } from '../../../../../../../shared/ide/discussionSettings';
import { generateBrief, parseBriefSectionsInto } from '../brief';

/** 构造 rail（收敔回退填充用） */
function makeRail(): DiscussionRail {
  return {
    focus: '导出链路',
    rootQuestion: '导出数据流如何保序？',
    you: '保留进度，丢弃草稿',
    understanding: '队列缓冲可保序',
    advice: '先做原型验证',
    persisted: false,
  };
}

/** 构造消息历史（2 轮 user + 2 轮 assistant） */
function makeMessages(): DiscussionMessage[] {
  return [
    { id: 'u1', role: 'user', kind: 'text', text: '讨论导出方案' },
    { id: 'a1', role: 'assistant', kind: 'text', text: '建议队列缓冲' },
    { id: 'u2', role: 'user', kind: 'text', text: '进度怎么办' },
    { id: 'a2', role: 'assistant', kind: 'text', text: '保留进度' },
  ];
}

/** 8 节完整 LLM 输出样例 */
const LLM_OUTPUT = [
  '### 1. 目标与边界（Human Frame）',
  '- 目标 A',
  '### 2. 根问题（Root Question）',
  '导出如何保序',
  '### 3. 用户已明确（User Decisions）',
  '- 保留进度',
  '### 4. 当前理解（Current Understanding）',
  '队列缓冲',
  '### 5. 候选方案（Options）',
  '- 方案一',
  '### 6. 风险与否定项（Risks & Rejected）',
  '未提取',
  '### 7. 建议与下一步（Advice & Next Steps）',
  '- 做原型',
  '### 8. 待澄清（Open Questions）',
  '超时处理',
].join('\n');

describe('generateBrief', () => {
  it('正常生成：markdown 含 LLM 输出 + 元数据节追加（9. 元数据）', async () => {
    const generate = jest.fn().mockResolvedValue(LLM_OUTPUT);
    const brief = await generateBrief(
      { sessionId: 'disc-1', depth: 2, elapsedSec: 95, messages: makeMessages(), rail: makeRail(), changeCount: 1 },
      { generate },
    );
    expect(brief.sessionId).toBe('disc-1');
    expect(brief.rootQuestion).toBe('导出数据流如何保序？');
    expect(brief.changeCount).toBe(1);
    expect(brief.injected).toBe(false);
    expect(brief.markdown).toContain(LLM_OUTPUT);
    // info 元数据节追加在末尾（序号 9，避免与骨架第 8 节冲突）
    const metaIdx = brief.markdown.indexOf('### 9. 元数据');
    expect(metaIdx).toBeGreaterThan(0);
    expect(metaIdx).toBeGreaterThan(brief.markdown.indexOf('超时处理'));
    expect(brief.markdown).toContain('- 讨论深度：2');
    expect(brief.markdown).toContain('- 讨论轮次：2');
    expect(brief.markdown).toContain('- 讨论时长：01:35');
    expect(brief.markdown).toContain('- 会话：disc-1');
    // info LLM 输出 + 追加的元数据节整体可被解析器解析，元数据节标题命中
    const parsed = parseBriefSectionsInto(brief.markdown);
    const metaParsed = parsed.find((s) => s.title === '元数据');
    expect(metaParsed?.index).toBe(9);
  });

  it('generate 抛错 → 静态回退：rail 内容填入对应节，其余未提取', async () => {
    const generate = jest.fn().mockRejectedValue(new Error('llm-down'));
    const brief = await generateBrief(
      { sessionId: 'disc-2', depth: 1, elapsedSec: 10, messages: makeMessages(), rail: makeRail(), changeCount: 0 },
      { generate },
    );
    expect(brief.rootQuestion).toBe('导出数据流如何保序？');
    // info 回退节填充
    expect(brief.markdown).toContain('导出数据流如何保序？');
    expect(brief.markdown).toContain('保留进度，丢弃草稿');
    expect(brief.markdown).toContain('先做原型验证');
    // info 未填节标注未提取
    expect(brief.markdown).toContain('未提取');
    expect(brief.markdown).toContain('### 9. 元数据');
    // info 8 节骨架完整可解析（骨架 8 节序号 1-8 + 元数据节序号 9，无重复序号冲突）
    const sections = parseBriefSectionsInto(brief.markdown);
    expect(sections).toHaveLength(9);
    expect(sections.map((s) => s.index)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });

  it('generate 返回空串 → 同样走静态回退', async () => {
    const generate = jest.fn().mockResolvedValue('   ');
    const brief = await generateBrief(
      { sessionId: 'disc-3', depth: 3, elapsedSec: 0, messages: [], rail: makeRail(), changeCount: 0 },
      { generate },
    );
    expect(brief.markdown).toContain('### 9. 元数据');
    expect(brief.markdown).toContain('- 讨论时长：00:00');
  });

  it('默认实现使用 buildBriefPrompt：generate 收到含 sessionId/depth 的 prompt 与对话历史', async () => {
    const generate = jest.fn().mockResolvedValue(LLM_OUTPUT);
    await generateBrief(
      { sessionId: 'disc-4', depth: 3, elapsedSec: 30, messages: makeMessages(), rail: makeRail(), changeCount: 0 },
      { generate },
    );
    expect(generate).toHaveBeenCalledTimes(1);
    const params = generate.mock.calls[0]![0] as {
      system: string;
      messages: { role: string; content: string }[];
      prompt: string;
      abortSignal?: AbortSignal;
    };
    expect(params.prompt).toContain('disc-4');
    expect(params.prompt).toContain('讨论深度：3');
    expect(params.prompt).toContain('目标与边界');
    // info messages 携带对话内容序列 + Rail 上下文尾块
    const joined = params.messages.map((m) => m.content).join('\n');
    expect(joined).toContain('讨论导出方案');
    expect(joined).toContain('[当前讨论状态]');
    expect(params.system.length).toBeGreaterThan(0);
    // info 30s 超时信号透传 generate 通道（Minor：超时可中止底层请求）
    expect(params.abortSignal).toBeInstanceOf(AbortSignal);
  });
});
