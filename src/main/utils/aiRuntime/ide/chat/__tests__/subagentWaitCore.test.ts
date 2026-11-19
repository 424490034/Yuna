import {
  formatSubagentWaitStatusLine,
  resolveWaitAgentTimeoutMs,
  WAIT_AGENT_DEFAULT_TIMEOUT_MS,
  WAIT_AGENT_MAX_TIMEOUT_MS,
} from '../subagentWaitCore';

describe('resolveWaitAgentTimeoutMs', () => {
  it('缺省取 5 分钟', () => {
    expect(resolveWaitAgentTimeoutMs()).toBe(WAIT_AGENT_DEFAULT_TIMEOUT_MS);
    expect(resolveWaitAgentTimeoutMs(Number.NaN)).toBe(WAIT_AGENT_DEFAULT_TIMEOUT_MS);
  });

  it('小数向下取整，最小 1ms', () => {
    expect(resolveWaitAgentTimeoutMs(12.9)).toBe(12);
    expect(resolveWaitAgentTimeoutMs(0)).toBe(1);
    expect(resolveWaitAgentTimeoutMs(-5)).toBe(1);
  });

  it('超过 30 分钟钳制到最大值', () => {
    expect(resolveWaitAgentTimeoutMs(WAIT_AGENT_MAX_TIMEOUT_MS + 1)).toBe(WAIT_AGENT_MAX_TIMEOUT_MS);
  });
});

describe('formatSubagentWaitStatusLine', () => {
  it('运行/等待输入/失败/停止报告均不含内部 task id', () => {
    const lines = [
      formatSubagentWaitStatusLine('running'),
      formatSubagentWaitStatusLine('waiting_input'),
      formatSubagentWaitStatusLine('failed', '超时未完成'),
      formatSubagentWaitStatusLine('stopped', '已被主 agent 停止'),
    ];
    for (const line of lines) {
      expect(line).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}/i);
      expect(line).not.toContain('task-');
    }
    expect(lines[0]).toContain('TaskOutput');
    expect(lines[1]).toContain('等待用户输入');
    expect(lines[2]).toContain('超时未完成');
    expect(lines[3]).toContain('已被主 agent 停止');
  });

  it('失败/停止缺少原因时给出占位而不伪造详情', () => {
    expect(formatSubagentWaitStatusLine('failed')).toContain('(no detail)');
    expect(formatSubagentWaitStatusLine('stopped')).toContain('(no detail)');
  });
});
