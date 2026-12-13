// info subagentStatusCore 单测：状态标记解析（三态/大小写/末次取值）+ 回灌格式化
import {
  ensureSubagentStatus,
  formatSubagentResultForModel,
  formatSubagentRetryText,
  parseSubagentStatus,
  SUBAGENT_RESULT_INLINE_MAX_CHARS,
  SUBAGENT_RESULT_MAX_CHARS,
  SUBAGENT_RESULT_MAX_LINES,
  SUBAGENT_RESULT_PREVIEW_CHARS,
  SUBAGENT_STATUS_INSTRUCTION,
  stripSubagentProgressNoise,
  summarizeRetryError,
  truncateSubagentResultForModel,
} from '../subagentStatusCore';

describe('parseSubagentStatus', () => {
  it('解析三态标记', () => {
    expect(parseSubagentStatus('结果\n[status: done]')).toBe('done');
    expect(parseSubagentStatus('结果\n[status: partial]')).toBe('partial');
    expect(parseSubagentStatus('结果\n[status: blocked]')).toBe('blocked');
  });

  it('容忍大小写与空白', () => {
    expect(parseSubagentStatus('[STATUS: DONE]')).toBe('done');
    expect(parseSubagentStatus('[ status :  Partial ]')).toBe('partial');
  });

  it('取最后一次出现', () => {
    expect(parseSubagentStatus('[status: partial]\n[status: done]')).toBe('done');
  });

  it('无标记 / 非法值 → undefined', () => {
    expect(parseSubagentStatus('')).toBeUndefined();
    expect(parseSubagentStatus('已完成，无需继续')).toBeUndefined();
    expect(parseSubagentStatus('[status: unknown]')).toBeUndefined();
  });
});

describe('ensureSubagentStatus', () => {
  it('已有状态标记时原样返回（不覆盖模型自评）', () => {
    expect(ensureSubagentStatus('结果\n[status: done]', 'partial')).toBe('结果\n[status: done]');
  });

  it('缺失状态时追加指定状态', () => {
    expect(ensureSubagentStatus('预算耗尽', 'partial')).toBe('预算耗尽\n\n[status: partial]');
    expect(ensureSubagentStatus('', 'blocked')).toBe('\n\n[status: blocked]');
  });
});

describe('formatSubagentResultForModel', () => {
  it('解析到状态时前置机器可读状态行，原文保留', () => {
    const out = formatSubagentResultForModel('做完了\n[status: done]');
    expect(out.startsWith('[subagent status: done]')).toBe(true);
    expect(out).toContain('做完了');
  });

  it('未解析到状态时原样返回（不伪造）', () => {
    expect(formatSubagentResultForModel('无标记')).toBe('无标记');
  });

  it('提供 agentId 且超限时只回传预览与 agent:// 指针', () => {
    const text = `${'甲'.repeat(SUBAGENT_RESULT_INLINE_MAX_CHARS + 100)}\n[status: done]`;
    const out = formatSubagentResultForModel(text, { agentId: 'ta-9' });
    expect(out.startsWith('[subagent status: done]')).toBe(true);
    expect(out).toContain('agent://ta-9');
    expect(out).toContain('truncated');
    expect(out.length).toBeLessThan(SUBAGENT_RESULT_PREVIEW_CHARS + 300);
  });

  it('提供 agentId 且未超限时原样返回', () => {
    expect(formatSubagentResultForModel('短结果', { agentId: 'ta-9' })).toBe('短结果');
  });
});

describe('stripSubagentProgressNoise', () => {
  it('删除纯进度点行与开头点串', () => {
    expect(stripSubagentProgressNoise('........\n正文\n...\n结论')).toBe('正文\n结论');
    expect(stripSubagentProgressNoise('...正文')).toBe('正文');
  });

  it('保留正文中的正常省略号', () => {
    expect(stripSubagentProgressNoise('甲……乙')).toBe('甲……乙');
  });

  it('删除标题前的进度点串', () => {
    expect(stripSubagentProgressNoise('结论...## 摘要')).toBe('结论## 摘要');
  });
});

describe('truncateSubagentResultForModel', () => {
  it('短结果原样返回', () => {
    expect(truncateSubagentResultForModel('short')).toBe('short');
  });

  it('超字符上限保留尾部并标记截断', () => {
    const text = `${'a'.repeat(20)}TAIL`;
    const out = truncateSubagentResultForModel(text, { maxChars: 10, maxLines: 100 });
    expect(out).toContain('truncated');
    expect(out.endsWith('TAIL')).toBe(true);
  });

  it('超行数上限保留尾部行', () => {
    const text = Array.from({ length: 10 }, (_, i) => `L${i}`).join('\n');
    const out = truncateSubagentResultForModel(text, { maxChars: 10_000, maxLines: 3 });
    expect(out.split('\n').slice(1)).toEqual(['L7', 'L8', 'L9']);
  });

  it('默认上限与子任务输出上限同量级', () => {
    expect(SUBAGENT_RESULT_MAX_CHARS).toBe(500_000);
    expect(SUBAGENT_RESULT_MAX_LINES).toBe(5_000);
    expect(SUBAGENT_RESULT_INLINE_MAX_CHARS).toBe(11_500);
    expect(SUBAGENT_RESULT_PREVIEW_CHARS).toBe(5_000);
  });
});

describe('SUBAGENT_STATUS_INSTRUCTION', () => {
  it('含三态字面量', () => {
    expect(SUBAGENT_STATUS_INSTRUCTION).toContain('[status: done]');
    expect(SUBAGENT_STATUS_INSTRUCTION).toContain('[status: partial]');
    expect(SUBAGENT_STATUS_INSTRUCTION).toContain('[status: blocked]');
  });
});

describe('formatSubagentRetryText', () => {
  it('等待期显示剩余秒数与错误摘要', () => {
    const text = formatSubagentRetryText(
      { attempt: 1, maxAttempts: 2, until: 5000, errorMessage: '网关超时\n重试' },
      3000,
    );
    expect(text).toBe('重试 1/2（2 秒后）：网关超时 重试');
  });

  it('到期后显示重试进行中', () => {
    const text = formatSubagentRetryText({ attempt: 2, maxAttempts: 2, until: 1000 }, 1000);
    expect(text).toBe('重试 2/2 中');
  });

  it('错误摘要单行化并截断到 80 字', () => {
    const long = '错'.repeat(120);
    const text = summarizeRetryError(`  a\n${long}  `);
    expect(text.startsWith('a ')).toBe(true);
    expect(text.length).toBe(80);
    expect(text).not.toContain('\n');
  });
});
