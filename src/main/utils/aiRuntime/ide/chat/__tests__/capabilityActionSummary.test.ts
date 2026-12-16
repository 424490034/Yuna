// info 能力动作摘要测试：完整方法链拼接、关键风险入参披露与文案降级

import { describeCapabilityAction } from '../capabilityToolsCore';

describe('describeCapabilityAction', () => {
  it('浏览器调用给出可读动作摘要', () => {
    expect(describeCapabilityAction('browser', { action: 'open', url: 'https://x.dev' })).toBe(
      '打开网页 https://x.dev',
    );
    expect(
      describeCapabilityAction('browser', {
        action: 'call',
        chain: [{ method: 'ariaSnapshot', args: [] }],
      }),
    ).toBe('读取无障碍树');
    expect(describeCapabilityAction('browser', { action: 'close' })).toBe('关闭浏览器标签页');
    expect(describeCapabilityAction('browser', { action: 'console', limit: 20 })).toBe(
      '读取页面控制台消息；上限 20 条',
    );
    expect(describeCapabilityAction('browser', { action: 'errors' })).toBe('读取页面错误与失败请求');
  });

  it('未知方法退化为可读文案而非空串', () => {
    expect(
      describeCapabilityAction('browser', {
        action: 'call',
        chain: [{ method: 'mystery', args: [] }],
      }),
    ).toBe('执行 mystery');
    expect(describeCapabilityAction('browser', undefined)).toBe('列举浏览器标签页');
    expect(describeCapabilityAction('unknown', { action: 'x' })).toBe('执行 unknown 动作');
  });

  it('浏览器两步链按顺序拼接动作语义', () => {
    const summary = describeCapabilityAction('browser', {
      action: 'call',
      chain: [{ method: 'goto', args: ['https://x.dev'] }, { method: 'type', args: ['hello'] }],
    });
    expect(summary).toContain('打开网址');
    expect(summary).toContain('输入文本');
    expect(summary).toContain('hello');
  });

  it('链中未知方法按执行类呈现', () => {
    const summary = describeCapabilityAction('browser', {
      action: 'call',
      chain: [{ method: 'goto', args: [] }, { method: 'mystery', args: [] }],
    });
    expect(summary).toContain('执行 mystery');
    expect(summary).not.toContain('读取');
  });

  it('浏览器打开页展示可执行文件路径与启动参数', () => {
    const summary = describeCapabilityAction('browser', {
      action: 'open',
      url: 'https://x.dev',
      app: 'C:\\apps\\chrome.exe',
      argv: ['--remote-debugging-port=9222'],
    });
    expect(summary).toContain('C:\\apps\\chrome.exe');
    expect(summary).toContain('--remote-debugging-port=9222');
  });

  it('浏览器打开页提示接管既有调试端点', () => {
    const summary = describeCapabilityAction('browser', {
      action: 'open',
      url: 'https://x.dev',
      app: 'http://127.0.0.1:9222',
    });
    expect(summary).toContain('接管既有调试端点');
  });

  it('浏览器打开页提示接管用户自己的浏览器', () => {
    const summary = describeCapabilityAction('browser', {
      action: 'open',
      url: 'https://x.dev',
      app: 'relay',
    });
    expect(summary).toContain('接管用户自己的浏览器');
  });

  it('浏览器打开页提示页面选择与证书忽略', () => {
    const summary = describeCapabilityAction('browser', {
      action: 'open',
      url: 'https://x.dev',
      app: 'chromium',
      target: 'cart',
      insecure: true,
    });
    expect(summary).toContain('选择页面 cart');
    expect(summary).toContain('忽略 HTTPS 证书错误');
    expect(summary).not.toContain('允许读取本地文件');
  });

  it('键入超长文本截断并标注', () => {
    const summary = describeCapabilityAction('browser', {
      action: 'call',
      chain: [{ method: 'type', args: ['a'.repeat(200)] }],
    });
    expect(summary).toContain('a'.repeat(80));
    expect(summary).toContain('已截断');
    expect(summary).not.toContain('a'.repeat(81));
  });

  it('浏览器打开页非法风险入参被忽略', () => {
    expect(() =>
      describeCapabilityAction('browser', { action: 'open', app: 'bad', insecure: 'yes' }),
    ).not.toThrow();
    expect(
      describeCapabilityAction('browser', { action: 'open', app: 'bad', insecure: 'yes' }),
    ).not.toContain('忽略 HTTPS 证书错误');
  });
});
