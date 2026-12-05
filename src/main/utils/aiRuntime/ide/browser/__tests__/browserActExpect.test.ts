/**
 * @jest-environment node
 */
// info 浏览器 act 期望校验纯函数测试：条件解析、快照判定、超时与中止

import {
  evaluateBrowserExpect,
  parseBrowserExpectSpec,
  waitForBrowserExpect,
  type BrowserExpectSnapshot,
} from '../browserActExpect';

/** 构造完整快照（缺省字段置空） */
function snapshot(partial: Partial<BrowserExpectSnapshot>): BrowserExpectSnapshot {
  return {
    url: 'https://example.com/',
    visible: null,
    text: null,
    value: null,
    count: null,
    ...partial,
  };
}

describe('parseBrowserExpectSpec', () => {
  it('解析 has_text / has_value / has_count / url_matches / visible', () => {
    expect(parseBrowserExpectSpec({ expect: 'has_text', expected_text: 'Hi' })).toMatchObject({
      type: 'has_text',
      text: 'Hi',
    });
    expect(parseBrowserExpectSpec({ expect: 'has_value', expected_text: 'v' })).toMatchObject({
      type: 'has_value',
      text: 'v',
    });
    expect(parseBrowserExpectSpec({ expect: 'has_count', expected_count: 3 })).toMatchObject({
      type: 'has_count',
      count: 3,
    });
    expect(parseBrowserExpectSpec({ expect: 'url_matches', expected_text: '/done$/' })).toMatchObject({
      type: 'url_matches',
    });
    expect(parseBrowserExpectSpec({ expect: 'visible' })).toMatchObject({ type: 'visible' });
  });

  it('未知 expect 抛出明确错误', () => {
    expect(() => parseBrowserExpectSpec({ expect: 'bogus' })).toThrow('unknown expect "bogus"');
  });

  it('缺少 expect 或必需值时抛出明确错误', () => {
    expect(() => parseBrowserExpectSpec({})).toThrow('expect is required for act');
    expect(() => parseBrowserExpectSpec({ expect: 'has_text' })).toThrow(
      'expected_text required for has_text',
    );
    expect(() => parseBrowserExpectSpec({ expect: 'has_value' })).toThrow(
      'expected_text required for has_value',
    );
    expect(() => parseBrowserExpectSpec({ expect: 'has_count' })).toThrow(
      'expected_count required for has_count',
    );
    expect(() => parseBrowserExpectSpec({ expect: 'url_matches' })).toThrow(
      'expected_text (regex) required for url_matches',
    );
    expect(() => parseBrowserExpectSpec({ expect: 'url_matches', expected_text: '(' })).toThrow(
      'invalid url_matches regex',
    );
  });
});

describe('evaluateBrowserExpect', () => {
  it('visible 成功与失败', () => {
    const spec = parseBrowserExpectSpec({ expect: 'visible' });
    expect(evaluateBrowserExpect(spec, snapshot({ visible: true })).ok).toBe(true);
    expect(evaluateBrowserExpect(spec, snapshot({ visible: false })).ok).toBe(false);
    expect(evaluateBrowserExpect(spec, snapshot({ visible: null })).ok).toBe(false);
  });

  it('has_text 成功与失败', () => {
    const spec = parseBrowserExpectSpec({ expect: 'has_text', expected_text: '提交' });
    expect(evaluateBrowserExpect(spec, snapshot({ text: '点击提交按钮' })).ok).toBe(true);
    const failed = evaluateBrowserExpect(spec, snapshot({ text: '取消' }));
    expect(failed.ok).toBe(false);
    expect(failed.reason).toContain('expected text to contain "提交"');
  });

  it('has_value 成功与失败', () => {
    const spec = parseBrowserExpectSpec({ expect: 'has_value', expected_text: 'typed' });
    expect(evaluateBrowserExpect(spec, snapshot({ value: 'typed' })).ok).toBe(true);
    const failed = evaluateBrowserExpect(spec, snapshot({ value: 'other' }));
    expect(failed.ok).toBe(false);
    expect(failed.reason).toContain('expected value "typed"');
  });

  it('has_count 成功与失败', () => {
    const spec = parseBrowserExpectSpec({ expect: 'has_count', expected_count: 2 });
    expect(evaluateBrowserExpect(spec, snapshot({ count: 2 })).ok).toBe(true);
    const failed = evaluateBrowserExpect(spec, snapshot({ count: 5 }));
    expect(failed.ok).toBe(false);
    expect(failed.reason).toContain('expected count 2, actual 5');
  });

  it('url_matches 成功与失败', () => {
    const spec = parseBrowserExpectSpec({ expect: 'url_matches', expected_text: '/done$/' });
    expect(evaluateBrowserExpect(spec, snapshot({ url: 'https://example.com/done' })).ok).toBe(true);
    const failed = evaluateBrowserExpect(spec, snapshot({ url: 'https://example.com/home' }));
    expect(failed.ok).toBe(false);
    expect(failed.reason).toContain('expected url to match');
  });

  it('读取异常按失败处理', () => {
    const spec = parseBrowserExpectSpec({ expect: 'visible' });
    const failed = evaluateBrowserExpect(spec, snapshot({ error: 'read boom' }));
    expect(failed.ok).toBe(false);
    expect(failed.reason).toBe('read boom');
  });
});

describe('waitForBrowserExpect', () => {
  it('快照满足时立即成功', async () => {
    const spec = parseBrowserExpectSpec({ expect: 'has_text', expected_text: 'Hi' });
    const result = await waitForBrowserExpect({
      spec,
      timeoutMs: 1_000,
      pollMs: 5,
      readSnapshot: async () => snapshot({ text: 'Hi there' }),
    });
    expect(result.ok).toBe(true);
  });

  it('始终不满足时在预算内超时并给出原因', async () => {
    const spec = parseBrowserExpectSpec({ expect: 'has_text', expected_text: 'never' });
    const started = Date.now();
    const result = await waitForBrowserExpect({
      spec,
      timeoutMs: 40,
      pollMs: 5,
      readSnapshot: async () => snapshot({ text: 'still not' }),
    });
    expect(result.ok).toBe(false);
    expect(result.reason).toContain('timed out after 40ms');
    expect(Date.now() - started).toBeGreaterThanOrEqual(30);
  });

  it('已中止信号直接返回取消', async () => {
    const controller = new AbortController();
    controller.abort();
    const spec = parseBrowserExpectSpec({ expect: 'visible' });
    const result = await waitForBrowserExpect({
      spec,
      timeoutMs: 1_000,
      signal: controller.signal,
      readSnapshot: async () => snapshot({ visible: true }),
    });
    expect(result.ok).toBe(false);
    expect(result.reason).toContain('aborted');
  });
});
