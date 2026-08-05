// info classifyError 测试 - 验证错误分类映射逻辑
import type { ErrorPart } from '../../../../types/parts';
import { classifyError } from '../classifyError';

/** 构建测试用 ErrorPart 工厂函数（payload 位于 data 中） */
function makeErrorPart(overrides: Partial<ErrorPart['data']> = {}): ErrorPart {
  return {
    id: 'test-error',
    type: 'data-error',
    timestamp: Date.now(),
    data: {
      message: '测试错误',
      ...overrides,
    },
  };
}

describe('classifyError', () => {
  // info 测试 1: 网络错误分类（code 匹配）
  it('NETWORK 错误码分类为 network', () => {
    const part = makeErrorPart({ code: 'NETWORK_ERROR', message: '连接失败' });
    const info = classifyError(part);
    expect(info.category).toBe('network');
    expect(info.label).toBe('网络错误');
    expect(info.icon).toBe('wifi');
    expect(info.retryable).toBe(true);
  });

  // info 测试 2: 网络错误分类（message 匹配）
  it('message 含"网络"分类为 network', () => {
    const part = makeErrorPart({ message: '网络连接失败' });
    const info = classifyError(part);
    expect(info.category).toBe('network');
  });

  // info 测试 3: 超时错误分类
  it('TIMEOUT 错误码分类为 timeout', () => {
    const part = makeErrorPart({ code: 'TIMEOUT', message: '请求超时' });
    const info = classifyError(part);
    expect(info.category).toBe('timeout');
    expect(info.label).toBe('请求超时');
    expect(info.icon).toBe('clock');
    expect(info.retryable).toBe(true);
  });

  // info 测试 4: 模型错误分类
  it('MODEL 错误码分类为 model', () => {
    const part = makeErrorPart({ code: 'MODEL_NOT_FOUND', message: '模型不存在' });
    const info = classifyError(part);
    expect(info.category).toBe('model');
    expect(info.label).toBe('模型不可用');
    expect(info.icon).toBe('robot');
    expect(info.retryable).toBe(false);
  });

  // info 测试 5: 配额错误分类
  it('QUOTA 错误码分类为 quota', () => {
    const part = makeErrorPart({ code: 'QUOTA_EXCEEDED', message: '配额超限' });
    const info = classifyError(part);
    expect(info.category).toBe('quota');
    expect(info.label).toBe('配额超限');
    expect(info.icon).toBe('stop');
    expect(info.retryable).toBe(true);
  });

  // info 测试 6: 审核错误分类
  it('MODERATION 错误码分类为 moderation', () => {
    const part = makeErrorPart({ code: 'CONTENT_FILTER', message: '内容审核拦截' });
    const info = classifyError(part);
    expect(info.category).toBe('moderation');
    expect(info.label).toBe('内容审核');
    expect(info.icon).toBe('safety');
    expect(info.retryable).toBe(false);
  });

  // info 测试 7: 中断错误分类
  it('INTERRUPT 错误码分类为 interrupt', () => {
    const part = makeErrorPart({ code: 'ABORT', message: '用户中断' });
    const info = classifyError(part);
    expect(info.category).toBe('interrupt');
    expect(info.label).toBe('流式中断');
    expect(info.icon).toBe('pause');
    expect(info.retryable).toBe(false);
  });

  // info 测试 8: 未知错误分类
  it('不匹配任何分类时为 unknown', () => {
    const part = makeErrorPart({ code: 'UNKNOWN', message: '未知错误' });
    const info = classifyError(part);
    expect(info.category).toBe('unknown');
    expect(info.label).toBe('未知错误');
    expect(info.icon).toBe('warning');
    expect(info.retryable).toBe(false);
  });

  // info 测试 9: retryable 透传 - part.retryable 为 true 时覆盖分类默认值
  it('part.retryable 为 true 时分类 retryable 也为 true', () => {
    const part = makeErrorPart({ code: 'MODEL_ERROR', message: '模型错误', retryable: true });
    const info = classifyError(part);
    expect(info.category).toBe('model');
    expect(info.retryable).toBe(true);
  });

  // info 测试 10: 429 状态码匹配 quota
  it('code 含 429 分类为 quota', () => {
    const part = makeErrorPart({ code: '429', message: 'Too Many Requests' });
    const info = classifyError(part);
    expect(info.category).toBe('quota');
  });

  // info 测试 11: ECONNREFUSED 匹配 network
  it('code 含 ECONNREFUSED 分类为 network', () => {
    const part = makeErrorPart({ code: 'ECONNREFUSED', message: 'Connection refused' });
    const info = classifyError(part);
    expect(info.category).toBe('network');
  });
});
