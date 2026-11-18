/**
 * prompts 单元测试（task 6：语音讨论提示词组装与 JSON 容错解析）
 *
 * @jest-environment node
 *
 * 覆盖简报要求的 5 个用例面：
 * - buildDiscussionSystemPrompt：口语化/无 Markdown/150 字约束 + 深度附加语 + Rail 上下文
 * - buildDiscussionMessages：过滤 discarded / spokenUntilSentence 截断 / file 转 [附件] 块 / 尾块
 * - parseRailJson：合法 / 围栏剥离 / 非法 null
 * - parseChangeDetection：合法 / 围栏 / 非法
 * - buildBriefPrompt：8 节标题与 sessionId/depth/elapsedSec
 */

import type {
  DiscussionMessage,
  DiscussionRail,
} from '../../../../../../../shared/ide/discussionSettings';
import {
  buildBriefPrompt,
  buildDiscussionMessages,
  buildDiscussionSystemPrompt,
  parseChangeDetection,
  parseRailJson,
} from '../prompts';

/** 构造 Rail 测试样本（focus/rootQuestion 断言依据） */
function makeRail(overrides?: Partial<DiscussionRail>): DiscussionRail {
  return {
    focus: '导出功能的数据流',
    rootQuestion: '如何保证导出不被打断',
    you: '必须保留导出进度',
    understanding: '当前方案用队列缓冲',
    advice: '先补中断测试',
    persisted: false,
    ...overrides,
  };
}

/** 构造消息样本 */
function makeMsg(overrides?: Partial<DiscussionMessage>): DiscussionMessage {
  return {
    id: 'm1',
    role: 'user',
    kind: 'text',
    text: '你好',
    ...overrides,
  };
}

describe('buildDiscussionSystemPrompt', () => {
  it('含口语化/无 Markdown/150 字约束', () => {
    const prompt = buildDiscussionSystemPrompt(2, makeRail());
    expect(prompt).toContain('口语');
    expect(prompt).toContain('Markdown');
    expect(prompt).toContain('150');
  });

  it('depth=1/2/3 各含对应附加语', () => {
    expect(buildDiscussionSystemPrompt(1, makeRail())).toContain('轻量讨论');
    expect(buildDiscussionSystemPrompt(2, makeRail())).toContain('平衡');
    expect(buildDiscussionSystemPrompt(3, makeRail())).toContain('多角度');
  });

  it('含 rail.focus 与 rail.rootQuestion', () => {
    const prompt = buildDiscussionSystemPrompt(2, makeRail());
    expect(prompt).toContain('导出功能的数据流');
    expect(prompt).toContain('如何保证导出不被打断');
  });
});

describe('buildDiscussionMessages', () => {
  it('过滤 discarded 消息', () => {
    const msgs = [
      makeMsg({ id: 'a', text: '保留' }),
      makeMsg({ id: 'b', role: 'assistant', kind: 'text', text: '丢弃', discarded: true }),
    ];
    const out = buildDiscussionMessages(msgs);
    const joined = out.map((m) => m.content).join('\n');
    expect(joined).toContain('保留');
    expect(joined).not.toContain('丢弃');
  });

  it('spokenUntilSentence 截断：2 句取前 2 句', () => {
    const msgs = [
      makeMsg({ id: 'a' }),
      makeMsg({
        id: 'b',
        role: 'assistant',
        kind: 'text',
        text: '第一句。第二句。第三句。第四句。',
        spokenUntilSentence: 2,
      }),
    ];
    const out = buildDiscussionMessages(msgs);
    const assistant = out.find((m) => m.role === 'assistant');
    expect(assistant?.content).toBe('第一句。第二句。');
  });

  it('file 消息转 [附件] 块且 8000 字截断', () => {
    const long = '字'.repeat(9000);
    const msgs = [makeMsg({ id: 'a', kind: 'file', text: 'spec.md', attachment: { name: 'spec.md', content: long } })];
    const out = buildDiscussionMessages(msgs);
    const first = out[0];
    if (!first) {
      throw new Error('消息数组为空');
    }
    expect(first.content).toContain('[附件] spec.md');
    expect(first.content).toContain(long.slice(0, 8000));
    expect(first.content.length).toBeLessThan(8200);
  });

  it('text+attachment 同传：正文 + [附件] 名行 + 内容，名行不重复', () => {
    // info 回合组装形态：text 已含 [附件] 名行（chat.ts textParts 拼接）
    const withHeader = makeMsg({
      id: 'a',
      text: '看下这个文件\n[附件] b.md',
      attachment: { name: 'b.md', content: '# 附件正文' },
    });
    const out1 = buildDiscussionMessages([withHeader]);
    expect(out1[0]?.content).toBe('看下这个文件\n[附件] b.md\n# 附件正文');
    // info 历史直接构造形态：text 不含名行
    const noHeader = makeMsg({
      id: 'b',
      text: '看下这个文件',
      attachment: { name: 'c.md', content: '# 另一份正文' },
    });
    const out2 = buildDiscussionMessages([noHeader]);
    expect(out2[0]?.content).toBe('看下这个文件\n[附件] c.md\n# 另一份正文');
  });

  it('尾块 [当前讨论状态] 存在且为 user 角色', () => {
    const out = buildDiscussionMessages([makeMsg()], makeRail());
    const last = out[out.length - 1];
    if (!last) {
      throw new Error('消息数组为空');
    }
    expect(last.role).toBe('user');
    expect(last.content).toContain('[当前讨论状态]');
    expect(last.content).toContain('导出功能的数据流');
  });
});

describe('parseRailJson', () => {
  it('合法 JSON 解析', () => {
    const rail = makeRail();
    const parsed = parseRailJson(JSON.stringify(rail));
    expect(parsed).toEqual(rail);
  });

  it('```json 围栏剥离', () => {
    const rail = makeRail();
    const parsed = parseRailJson('```json\n' + JSON.stringify(rail) + '\n```');
    expect(parsed).toEqual(rail);
  });

  it('非法返回 null', () => {
    expect(parseRailJson('不是 JSON')).toBeNull();
  });
});

describe('parseChangeDetection', () => {
  it('合法解析', () => {
    expect(parseChangeDetection('{"changed":true,"newQuestion":"新问题"}')).toEqual({
      changed: true,
      newQuestion: '新问题',
    });
  });

  it('围栏剥离', () => {
    expect(parseChangeDetection('```\n{"changed":false,"newQuestion":""}\n```')).toEqual({
      changed: false,
      newQuestion: '',
    });
  });

  it('非法返回 null', () => {
    expect(parseChangeDetection('oops')).toBeNull();
  });
});

describe('buildBriefPrompt', () => {
  it('含 8 节标题与 sessionId/depth/elapsedSec', () => {
    const prompt = buildBriefPrompt('disc-123', 2, 300);
    expect(prompt).toContain('disc-123');
    expect(prompt).toContain('300');
    expect(prompt).toContain('### 1. 目标与边界（Human Frame）');
    expect(prompt.match(/### \d\./g)?.length).toBe(8);
  });
});
