// info 能力动作摘要测试：完整方法链拼接、关键风险入参披露与文案降级

import { describeCapabilityAction } from '../capabilityToolsCore';

describe('describeCapabilityAction', () => {
  it('桌面调用给出可读动作摘要', () => {
    expect(
      describeCapabilityAction('computer', {
        action: 'call',
        chain: [{ method: 'click', args: [10, 20] }],
      }),
    ).toBe('点击');
    expect(
      describeCapabilityAction('computer', {
        action: 'call',
        chain: [{ method: 'type', args: ['hi'] }],
      }),
    ).toContain('输入文本');
    // info 模型自述的只读标记只作为事实标注呈现，不得表述为已生效的能力限制
    const runSummary = describeCapabilityAction('computer', { action: 'run', read_only: true });
    expect(runSummary).toContain('执行桌面脚本');
    expect(runSummary).toContain('模型声明只读约束');
    expect(runSummary).not.toContain('只读执行桌面脚本');
    expect(describeCapabilityAction('computer', { action: 'close' })).toBe('关闭桌面会话');
  });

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
      describeCapabilityAction('computer', {
        action: 'call',
        chain: [{ method: 'mystery', args: [] }],
      }),
    ).toBe('执行 mystery');
    expect(describeCapabilityAction('computer', undefined)).toBe('读取桌面能力');
    expect(describeCapabilityAction('unknown', { action: 'x' })).toBe('执行 unknown 动作');
  });

  it('桌面两步链同时体现定位窗口与输入文本', () => {
    const summary = describeCapabilityAction('computer', {
      action: 'call',
      chain: [{ method: 'window', args: ['w-1'] }, { method: 'type', args: ['hello'] }],
    });
    expect(summary).toContain('定位窗口');
    expect(summary).toContain('输入文本');
  });

  it('桌面写值链体现写值语义', () => {
    const summary = describeCapabilityAction('computer', {
      action: 'call',
      chain: [{ method: 'ref', args: ['e1'] }, { method: 'setValue', args: ['abc'] }],
    });
    expect(summary).toContain('设置元素值');
  });

  it('链中未知方法按执行类呈现', () => {
    const summary = describeCapabilityAction('computer', {
      action: 'call',
      chain: [{ method: 'window', args: [] }, { method: 'mystery', args: [] }],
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

  it('桌面键入文本在摘要中展示', () => {
    const summary = describeCapabilityAction('computer', {
      action: 'call',
      chain: [{ method: 'type', args: ['hello world'] }],
    });
    expect(summary).toContain('hello world');
  });

  it('桌面键入超长文本截断并标注', () => {
    const summary = describeCapabilityAction('computer', {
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
