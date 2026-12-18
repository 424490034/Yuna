/**
 * @jest-environment node
 */
/**
 * cuaMetricsLogCore 单元测试：结构化指标日志格式与错误码提取。
 */
import {
  extractToolErrorCode,
  formatApprovalWaitLog,
  formatStepMetricLog,
  formatToolCallLog,
  formatToolMediaLog,
} from '../cuaMetricsLogCore';

describe('cuaMetricsLogCore', () => {
  it('formatApprovalWaitLog 输出审批等待事件并取整耗时', () => {
    const line = formatApprovalWaitLog({
      threadId: 't1',
      toolName: 'use_system_input',
      approvalId: 'ta:t1:1',
      outcome: 'timeout',
      waitedMs: 120000.4,
      mappedOutcome: 'cancelled',
    });
    expect(JSON.parse(line)).toEqual({
      event: 'approval.wait',
      threadId: 't1',
      toolName: 'use_system_input',
      approvalId: 'ta:t1:1',
      outcome: 'timeout',
      waitedMs: 120000,
      mappedOutcome: 'cancelled',
    });
  });

  it('formatToolCallLog 输出工具耗时与错误码', () => {
    const line = formatToolCallLog({
      threadId: 't1',
      toolName: 'cua_run_code',
      callId: 'c1',
      durationMs: 734.6,
      isError: true,
      errorCode: 'WINDOW_CHANGED',
    });
    expect(JSON.parse(line)).toEqual({
      event: 'tool.call',
      threadId: 't1',
      toolName: 'cua_run_code',
      callId: 'c1',
      durationMs: 735,
      isError: true,
      errorCode: 'WINDOW_CHANGED',
    });
  });

  it('formatToolMediaLog 输出截图读取与编码字节数', () => {
    const line = formatToolMediaLog({
      toolName: 'cua_run_code',
      images: 1,
      reencoded: 1,
      skipped: 0,
      failed: 0,
      inputBytes: 900000,
      outputBytes: 300000,
    });
    expect(JSON.parse(line)).toMatchObject({
      event: 'tool.media',
      toolName: 'cua_run_code',
      inputBytes: 900000,
      outputBytes: 300000,
    });
  });

  it('formatStepMetricLog 输出每步首事件耗时', () => {
    const line = formatStepMetricLog({
      threadId: 't1',
      step: 2,
      firstEventKind: 'tool-call',
      elapsedMs: 1234,
      modelId: 'm1',
      provider: 'p1',
    });
    expect(JSON.parse(line)).toEqual({
      event: 'turn.step',
      threadId: 't1',
      step: 2,
      firstEventKind: 'tool-call',
      elapsedMs: 1234,
      modelId: 'm1',
      provider: 'p1',
    });
  });

  it('extractToolErrorCode 支持对象 code 与文本括号错误码', () => {
    expect(extractToolErrorCode({ code: 'E_TIMEOUT' })).toBe('E_TIMEOUT');
    expect(extractToolErrorCode(new Error('[WINDOW_CHANGED] window moved'))).toBe(
      'WINDOW_CHANGED',
    );
    expect(extractToolErrorCode('tool failed with ACCESS_DENIED')).toBe('ACCESS_DENIED');
    expect(extractToolErrorCode(new Error('普通错误'))).toBeUndefined();
  });
});
