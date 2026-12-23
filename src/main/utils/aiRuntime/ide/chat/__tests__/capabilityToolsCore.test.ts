// info 能力工具核心测试：注册计划、只读判定与模型可见结果转译

import {
  isReadOnlyCapabilityCall,
  resolveCapabilityToolPlan,
  toModelToolContent,
} from '../capabilityToolsCore';

describe('capabilityToolsCore', () => {
  it('统一浏览器工具始终注册到模型工具面', () => {
    const plan = resolveCapabilityToolPlan({
      browserEngine: 'builtin',
      externalBrowserMode: 'auto',
      useDedicatedProfile: false,
    });
    expect(plan.browserTool).toBe(true);
    expect(Object.prototype.hasOwnProperty.call(plan, 'computerTool')).toBe(false);
  });

  it('外置引擎同样注册统一浏览器工具', () => {
    const plan = resolveCapabilityToolPlan({
      browserEngine: 'external',
      externalBrowserMode: 'auto',
      useDedicatedProfile: false,
    });
    expect(plan.browserTool).toBe(true);
    expect(Object.prototype.hasOwnProperty.call(plan, 'computerTool')).toBe(false);
  });

  it('强制内置只限制路由，不移除模型可见工具', () => {
    const plan = resolveCapabilityToolPlan(
      { browserEngine: 'external', externalBrowserMode: 'auto', useDedicatedProfile: false },
      { forceBuiltinBrowser: true }
    );
    expect(plan.browserTool).toBe(true);
    expect(plan.forceBuiltinBrowser).toBe(true);
  });

  it('已下线的电脑操作工具不再参与只读判定（一律视为执行类）', () => {
    expect(isReadOnlyCapabilityCall('computer', { action: 'capabilities' })).toBe(false);
    expect(
      isReadOnlyCapabilityCall('computer', {
        action: 'call',
        chain: [{ method: 'screenshot', args: [] }],
      }),
    ).toBe(false);
  });

  it('统一浏览器状态与页面快照为只读', () => {
    expect(isReadOnlyCapabilityCall('browser', { action: 'status' })).toBe(true);
    expect(isReadOnlyCapabilityCall('browser', { action: 'snapshot' })).toBe(true);
    expect(isReadOnlyCapabilityCall('browser', { action: 'screenshot' })).toBe(true);
  });

  it('完整协议的标签列表、控制台与错误读取为只读', () => {
    expect(isReadOnlyCapabilityCall('browser', { action: 'tabs' })).toBe(true);
    expect(isReadOnlyCapabilityCall('browser', { action: 'console' })).toBe(true);
    expect(isReadOnlyCapabilityCall('browser', { action: 'errors' })).toBe(true);
    expect(isReadOnlyCapabilityCall('browser', { action: 'call' })).toBe(false);
  });

  it('统一浏览器打开、交互与关闭均为执行类', () => {
    for (const action of ['open', 'act', 'close']) {
      expect(isReadOnlyCapabilityCall('browser', { action })).toBe(false);
    }
  });

  it('统一浏览器打开指定地址按执行类处理', () => {
    expect(isReadOnlyCapabilityCall('browser', { action: 'open', url: 'https://x' })).toBe(false);
  });

  it('外置浏览器非法入参按执行类处理', () => {
    expect(isReadOnlyCapabilityCall('browser', undefined)).toBe(false);
    expect(isReadOnlyCapabilityCall('browser', { action: 'mystery' })).toBe(false);
  });

  it('结果转译产出文本与图片内容块', () => {
    const content = toModelToolContent({
      content: [
        { type: 'text', text: 'ok' },
        { type: 'image', data: 'BASE64', mimeType: 'image/png' },
      ],
    });
    expect(content.value).toEqual([
      { type: 'text', text: 'ok' },
      { type: 'file-data', data: 'BASE64', mediaType: 'image/png' },
    ]);
  });

  it('图片块缺省媒体类型回落 png', () => {
    const content = toModelToolContent({
      content: [{ type: 'image', data: 'BASE64' }],
    });
    expect(content.value).toEqual([
      { type: 'file-data', data: 'BASE64', mediaType: 'image/png' },
    ]);
  });

  it('空结果产出空内容数组', () => {
    expect(toModelToolContent(undefined).value).toEqual([]);
  });

  it('错误结果按 error: 前缀呈现', () => {
    const content = toModelToolContent({
      isError: true,
      content: [{ type: 'text', text: '能力调用失败' }],
    });
    expect(content.value).toEqual([{ type: 'text', text: 'error: 能力调用失败' }]);
  });
});
