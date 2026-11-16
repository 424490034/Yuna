/**
 * anthropicCacheCore 注入区断点锚定测试。
 *
 * 覆盖：注入前后断点位置一致、tool 后注入、步骤报告追加在 assistant 后、
 * 连续唤醒批次无 tool 结果、多注入、非注入形态零变化。
 */

import {
  resolveInjectionTailStart,
  selectCacheBreakpointIndexes,
  type CacheBreakpointMessage,
} from '../anthropicCacheCore';

/**
 * 构造消息。
 * @param role 角色
 * @param content 正文
 * @returns 消息
 */
function msg(role: string, content: string): CacheBreakpointMessage {
  return { role, content };
}

/** 取某下标消息的标记正文（用于断言断点停在哪个稳定锚点） */
function contentAt(messages: readonly CacheBreakpointMessage[], index: number): string {
  return String(messages[index].content);
}

describe('resolveInjectionTailStart 注入区识别', () => {
  it('末尾不是 user 时不算注入区', () => {
    expect(resolveInjectionTailStart([msg('user', 'u0'), msg('assistant', 'a0')])).toBeUndefined();
  });

  it('tool 后追加 user 视为注入区', () => {
    const messages = [msg('user', 'u0'), msg('assistant', 'a0'), msg('tool', 't0'), msg('user', 'inj')];
    expect(resolveInjectionTailStart(messages)).toBe(3);
  });

  it('assistant 后追加 user 视为注入区（步骤报告形态）', () => {
    const messages = [
      msg('user', 'u0'),
      msg('assistant', 'a0'),
      msg('user', '<task-step-report kind="progress">report</task-step-report>'),
    ];
    expect(resolveInjectionTailStart(messages)).toBe(2);
  });

  it('连续注入批次识别为同一个尾部 user 块', () => {
    const messages = [
      msg('user', 'u0'),
      msg('assistant', 'a0'),
      msg('user', '<system-notice>i1</system-notice>'),
      msg('user', '<advisor-notes>i2</advisor-notes>'),
    ];
    expect(resolveInjectionTailStart(messages)).toBe(2);
  });

  it('首条即 user 且无前序模型产出时不算注入区', () => {
    expect(resolveInjectionTailStart([msg('user', 'u0')])).toBeUndefined();
  });
});

describe('selectCacheBreakpointIndexes 注入前后断点一致', () => {
  it('tool 后注入不移动已建立的边界 user 断点', () => {
    const before = [msg('user', 'u0'), msg('assistant', 'a0'), msg('tool', 't0')];
    const beforeIndexes = selectCacheBreakpointIndexes(before);
    expect(contentAt(before, beforeIndexes[0])).toBe('u0');
    const after = [...before, msg('user', 'injection')];
    const afterIndexes = selectCacheBreakpointIndexes(after);
    // info 已建立的 u0 断点保留，新注入消息成为新的尾断点
    expect(afterIndexes).toContain(0);
    expect(afterIndexes).toContain(3);
  });

  it('步骤报告追加在 assistant 后仍保留边界 user 断点', () => {
    const before = [msg('user', 'u0'), msg('assistant', 'work')];
    expect(selectCacheBreakpointIndexes(before)).toEqual([0]);
    const after = [
      ...before,
      msg('user', '<task-step-report kind="progress">step-report</task-step-report>'),
    ];
    const indexes = selectCacheBreakpointIndexes(after);
    expect(indexes).toContain(0);
    expect(indexes).toContain(2);
  });

  it('连续唤醒批次无 tool 结果时锚点不随批次前移', () => {
    const base = [
      msg('user', 'u0'),
      msg('assistant', 'a0'),
      msg('user', '<system-notice>wake-1</system-notice>'),
    ];
    const first = selectCacheBreakpointIndexes(base);
    expect(first).toContain(0);
    const second = selectCacheBreakpointIndexes([
      ...base,
      msg('user', '<system-notice>wake-2</system-notice>'),
    ]);
    // info 第二个唤醒批次到达后，已建立的断点集合仍被完整保留
    expect(second).toEqual(expect.arrayContaining(first));
    expect(second).toContain(0);
    expect(second).toContain(3);
  });

  it('一次追加多条注入时边界 user 断点保持稳定', () => {
    const base = [msg('user', 'u0'), msg('assistant', 'a0')];
    const indexes = selectCacheBreakpointIndexes([
      ...base,
      msg('user', '<task-step-report kind="progress">i1</task-step-report>'),
      msg('user', '<task-step-report kind="progress">i2</task-step-report>'),
      msg('user', '<task-step-report kind="progress">i3</task-step-report>'),
    ]);
    expect(indexes).toContain(0);
    expect(indexes).toContain(4);
  });

  it('真实当前轮 user 与注入相邻时两者断点都保留', () => {
    const messages = [
      msg('user', 'u0'),
      msg('assistant', 'a0'),
      msg('user', 'u1'),
      msg('user', '<system-notice>injection</system-notice>'),
    ];
    const indexes = selectCacheBreakpointIndexes(messages);
    // info u1 是当前轮真实 user，u0 是上一轮边界，两者都不得被注入挤出
    expect(indexes).toContain(0);
    expect(indexes).toContain(2);
    expect(indexes).toContain(3);
  });

  it('长会话 decimation 锚点在注入后保持', () => {
    const messages: CacheBreakpointMessage[] = [];
    for (let turn = 0; turn < 30; turn += 1) {
      messages.push(msg('user', `u${turn}`));
      messages.push(msg('assistant', `a${turn}`));
    }
    const before = selectCacheBreakpointIndexes(messages);
    // info 30 turn 达标后 decimation 锚点落在最新达标的 user turn 起始
    const decimationAnchor = messages.length - 2;
    expect(before).toContain(decimationAnchor);
    messages.push(msg('user', '<system-notice>injection</system-notice>'));
    const after = selectCacheBreakpointIndexes(messages);
    expect(after).toContain(decimationAnchor);
    expect(after).toContain(messages.length - 1);
  });
});

describe('selectCacheBreakpointIndexes 非注入零变化', () => {
  it('普通多轮对话断点位置保持不变', () => {
    const messages = [
      msg('user', 'u0'),
      msg('assistant', 'a0'),
      msg('user', 'u1'),
      msg('assistant', 'a1'),
    ];
    expect(selectCacheBreakpointIndexes(messages)).toEqual([0, 2]);
  });

  it('纯 user 单条仅有尾断点', () => {
    expect(selectCacheBreakpointIndexes([msg('user', 'u0')])).toEqual([0]);
  });

  it('assistant 结尾时尾断点落在最近 user', () => {
    const messages = [msg('user', 'u0'), msg('assistant', 'a0'), msg('tool', 't0')];
    expect(selectCacheBreakpointIndexes(messages)).toEqual([0, 2]);
  });
});
