/**
 * @jest-environment node
 */
// info 统一浏览器能力动作到 Edge 原生动作的映射测试

import {
  mapCapabilityBrowserAction,
  readCapabilityTarget,
} from '../edgeCapabilityActions';

/** 断言映射成功并返回入参 */
function expectOk(raw: unknown): Record<string, unknown> {
  const result = mapCapabilityBrowserAction(raw);
  expect(result.ok).toBe(true);
  if (!result.ok) {
    throw new Error(result.reason);
  }
  return result.input as unknown as Record<string, unknown>;
}

/** 断言映射失败并返回原因 */
function expectFail(raw: unknown): string {
  const result = mapCapabilityBrowserAction(raw);
  expect(result.ok).toBe(false);
  if (result.ok) {
    throw new Error('expected map failure');
  }
  return result.reason;
}

describe('mapCapabilityBrowserAction', () => {
  it('status 映射为 getState', () => {
    expect(expectOk({ action: 'status' })).toEqual({ action: 'getState' });
  });

  it('open 映射为 navigate 并透传超时', () => {
    expect(expectOk({ action: 'open', url: 'http://127.0.0.1:9400/', timeout_ms: 5000 })).toEqual({
      action: 'navigate',
      url: 'http://127.0.0.1:9400/',
      timeoutMs: 5000,
    });
  });

  it('open 缺少 url 失败', () => {
    expect(expectFail({ action: 'open' })).toContain('url');
  });

  it('snapshot 映射为 readPage', () => {
    expect(expectOk({ action: 'snapshot' })).toEqual({ action: 'readPage' });
  });

  it('screenshot 映射为 screenshotPage 并透传路径', () => {
    expect(expectOk({ action: 'screenshot', path: '.yuna/shot.png' })).toEqual({
      action: 'screenshotPage',
      filePath: '.yuna/shot.png',
    });
  });

  it('screenshot 整页截图明确失败', () => {
    expect(expectFail({ action: 'screenshot', full_page: true })).toContain('整页');
  });

  it('close 映射为 closeTab', () => {
    expect(expectOk({ action: 'close' })).toEqual({ action: 'closeTab' });
  });

  it('act click 映射为 clickElement', () => {
    expect(expectOk({ action: 'act', operation: 'click', selector: '#go' })).toEqual({
      action: 'clickElement',
      selector: '#go',
    });
  });

  it('act click 缺少 selector 失败', () => {
    expect(expectFail({ action: 'act', operation: 'click' })).toContain('selector');
  });

  it('act fill 读取 value 映射为 inputText', () => {
    expect(expectOk({ action: 'act', operation: 'fill', selector: '#q', value: '你好' })).toEqual({
      action: 'inputText',
      selector: '#q',
      text: '你好',
    });
  });

  it('act press_key 映射为 pressKey', () => {
    expect(expectOk({ action: 'act', operation: 'press_key', key: 'Enter' })).toEqual({
      action: 'pressKey',
      key: 'Enter',
    });
  });

  it('act hover / wait / navigate 映射到对应动作', () => {
    expect(expectOk({ action: 'act', operation: 'hover', selector: '#go' })).toEqual({
      action: 'hover',
      selector: '#go',
    });
    expect(expectOk({ action: 'act', operation: 'wait', selector: '#go' })).toEqual({
      action: 'waitForSelector',
      selector: '#go',
    });
    expect(
      expectOk({ action: 'act', operation: 'navigate', url: 'http://127.0.0.1:9400/' }),
    ).toEqual({ action: 'navigate', url: 'http://127.0.0.1:9400/' });
  });

  it('act scroll 数字 value 映射为 deltaY', () => {
    expect(expectOk({ action: 'act', operation: 'scroll', value: '600' })).toEqual({
      action: 'scroll',
      value: '600',
      deltaY: 600,
    });
  });

  it('act scroll 带 selector 时透传对齐选择器', () => {
    expect(
      expectOk({ action: 'act', operation: 'scroll', selector: '#out', value: '#out' }),
    ).toEqual({ action: 'scroll', selector: '#out', value: '#out' });
  });

  it('act 未知 operation 失败', () => {
    expect(expectFail({ action: 'act', operation: 'explode' })).toContain('operation');
  });

  it('未知 action / 非对象入参失败', () => {
    expect(expectFail({ action: 'teleport' })).toContain('未知');
    expect(expectFail(null)).toContain('对象');
  });
});

describe('readCapabilityTarget', () => {
  it('读取 target 字符串', () => {
    expect(readCapabilityTarget({ action: 'snapshot', target: 'AgentChat' })).toBe('AgentChat');
    expect(readCapabilityTarget({ action: 'snapshot' })).toBeUndefined();
    expect(readCapabilityTarget('bad')).toBeUndefined();
  });
});
