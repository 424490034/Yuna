// info diagnosisService 测试 — 错误诊断服务
import type { ErrorPart } from '../../../../types/parts';
import { getErrorDiagnosis } from '../diagnosisService';

// info 构造测试用 ErrorPart（payload 位于 data 中）
function makeErrorPart(overrides: Partial<ErrorPart['data']> = {}): ErrorPart {
  return {
    id: 'error-1',
    type: 'data-error',
    timestamp: Date.now(),
    data: {
      message: '测试错误消息',
      ...overrides,
    },
  };
}

describe('getErrorDiagnosis', () => {
  it('网络错误诊断包含正确的分类和解决方案', () => {
    const part = makeErrorPart({ code: 'NETWORK_ERROR', message: '连接失败，请检查网络' });
    const diagnosis = getErrorDiagnosis(part);

    expect(diagnosis.category.category).toBe('network');
    expect(diagnosis.category.label).toBe('网络错误');
    expect(diagnosis.message).toBe('连接失败，请检查网络');
    expect(diagnosis.solutions.length).toBeGreaterThan(0);
    expect(diagnosis.troubleshootingSteps.length).toBeGreaterThan(0);
  });

  it('网络错误解决方案包含网络检查', () => {
    const part = makeErrorPart({ code: 'NETWORK_ERROR', message: '连接失败' });
    const diagnosis = getErrorDiagnosis(part);

    const hasNetworkAction = diagnosis.solutions.some((s) => s.actionType === 'network');
    expect(hasNetworkAction).toBe(true);
  });

  it('超时错误诊断包含重试方案', () => {
    const part = makeErrorPart({ code: 'TIMEOUT', message: '请求超时' });
    const diagnosis = getErrorDiagnosis(part);

    expect(diagnosis.category.category).toBe('timeout');
    const hasRetry = diagnosis.solutions.some((s) => s.actionType === 'retry');
    expect(hasRetry).toBe(true);
  });

  it('模型错误诊断包含切换模型方案', () => {
    const part = makeErrorPart({ code: 'MODEL_NOT_FOUND', message: '模型不存在或已下线' });
    const diagnosis = getErrorDiagnosis(part);

    expect(diagnosis.category.category).toBe('model');
    const hasSwitchModel = diagnosis.solutions.some((s) => s.actionType === 'switch_model');
    expect(hasSwitchModel).toBe(true);
  });

  it('配额超限诊断包含升级方案', () => {
    const part = makeErrorPart({ code: 'QUOTA_EXCEEDED', message: 'API 配额超限' });
    const diagnosis = getErrorDiagnosis(part);

    expect(diagnosis.category.category).toBe('quota');
    const hasUpgrade = diagnosis.solutions.some((s) => s.actionType === 'upgrade');
    expect(hasUpgrade).toBe(true);
  });

  it('内容审核诊断包含对应的排查步骤', () => {
    const part = makeErrorPart({ code: 'CONTENT_FILTER', message: '内容审核未通过' });
    const diagnosis = getErrorDiagnosis(part);

    expect(diagnosis.category.category).toBe('moderation');
    expect(diagnosis.troubleshootingSteps.length).toBeGreaterThan(0);
  });

  it('中断错误诊断包含排查步骤', () => {
    const part = makeErrorPart({ code: 'ABORT', message: '用户中断' });
    const diagnosis = getErrorDiagnosis(part);

    expect(diagnosis.category.category).toBe('interrupt');
    expect(diagnosis.troubleshootingSteps.length).toBeGreaterThan(0);
  });

  it('未知错误诊断包含通用排查步骤', () => {
    const part = makeErrorPart({ code: 'UNKNOWN_ERR', message: '未知错误' });
    const diagnosis = getErrorDiagnosis(part);

    expect(diagnosis.category.category).toBe('unknown');
    expect(diagnosis.troubleshootingSteps.length).toBeGreaterThan(0);
  });

  it('诊断结果包含时间戳', () => {
    const part = makeErrorPart({ message: '错误消息' });
    const diagnosis = getErrorDiagnosis(part);

    expect(diagnosis.timestamp).toBeGreaterThan(0);
  });

  it('诊断结果包含原始错误码和消息', () => {
    const part = makeErrorPart({ code: 'TIMEOUT', message: '请求超时，请稍后重试' });
    const diagnosis = getErrorDiagnosis(part);

    expect(diagnosis.code).toBe('TIMEOUT');
    expect(diagnosis.message).toBe('请求超时，请稍后重试');
  });
});