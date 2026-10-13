// info subagentStatusCore 单测：状态标记解析（三态/大小写/末次取值）+ 回灌格式化
import {
  formatSubagentResultForModel,
  parseSubagentStatus,
  SUBAGENT_STATUS_INSTRUCTION,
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

describe('formatSubagentResultForModel', () => {
  it('解析到状态时前置机器可读状态行，原文保留', () => {
    const out = formatSubagentResultForModel('做完了\n[status: done]');
    expect(out.startsWith('[subagent status: done]')).toBe(true);
    expect(out).toContain('做完了');
  });

  it('未解析到状态时原样返回（不伪造）', () => {
    expect(formatSubagentResultForModel('无标记')).toBe('无标记');
  });
});

describe('SUBAGENT_STATUS_INSTRUCTION', () => {
  it('含三态字面量', () => {
    expect(SUBAGENT_STATUS_INSTRUCTION).toContain('[status: done]');
    expect(SUBAGENT_STATUS_INSTRUCTION).toContain('[status: partial]');
    expect(SUBAGENT_STATUS_INSTRUCTION).toContain('[status: blocked]');
  });
});
