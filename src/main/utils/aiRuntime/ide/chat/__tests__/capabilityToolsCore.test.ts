// info 能力工具核心测试：注册计划、只读判定与模型可见结果转译

import {
  isReadOnlyCapabilityCall,
  resolveCapabilityToolPlan,
  toModelToolContent,
} from '../capabilityToolsCore';

describe('capabilityToolsCore', () => {
  it('内置引擎不注册外置浏览器工具', () => {
    const plan = resolveCapabilityToolPlan({
      browserEngine: 'builtin',
      externalBrowserMode: 'auto',
      computerEnabled: false,
    });
    expect(plan.browserTool).toBe(false);
    expect(plan.computerTool).toBe(false);
  });

  it('外置引擎注册外置浏览器工具', () => {
    const plan = resolveCapabilityToolPlan({
      browserEngine: 'external',
      externalBrowserMode: 'auto',
      computerEnabled: false,
    });
    expect(plan.browserTool).toBe(true);
    expect(plan.computerTool).toBe(false);
  });

  it('Edge 窗口强制内置引擎，即使全局为外置', () => {
    const plan = resolveCapabilityToolPlan(
      { browserEngine: 'external', externalBrowserMode: 'auto', computerEnabled: true },
      { forceBuiltinBrowser: true }
    );
    expect(plan.browserTool).toBe(false);
    expect(plan.computerTool).toBe(true);
  });

  it('电脑操作开关独立生效', () => {
    const plan = resolveCapabilityToolPlan({
      browserEngine: 'builtin',
      externalBrowserMode: 'auto',
      computerEnabled: true,
    });
    expect(plan.computerTool).toBe(true);
    expect(plan.browserTool).toBe(false);
  });

  it('电脑能力探测判定为只读', () => {
    expect(isReadOnlyCapabilityCall('computer', { action: 'capabilities' })).toBe(true);
  });

  it('电脑点击判定为执行类', () => {
    expect(
      isReadOnlyCapabilityCall('computer', {
        action: 'call',
        chain: [{ method: 'click', args: [10, 20] }],
      }),
    ).toBe(false);
  });

  it('电脑截屏判定为只读', () => {
    expect(
      isReadOnlyCapabilityCall('computer', {
        action: 'call',
        chain: [{ method: 'screenshot', args: [] }],
      }),
    ).toBe(true);
  });

  it('外置浏览器调用按执行类处理', () => {
    expect(isReadOnlyCapabilityCall('browser', { action: 'open', url: 'https://x' })).toBe(false);
  });

  it('外置浏览器标签列举为只读', () => {
    expect(isReadOnlyCapabilityCall('browser', { action: 'tabs' })).toBe(true);
  });

  it('外置浏览器控制台与错误读取为只读', () => {
    expect(isReadOnlyCapabilityCall('browser', { action: 'console' })).toBe(true);
    expect(isReadOnlyCapabilityCall('browser', { action: 'errors' })).toBe(true);
  });

  it('外置浏览器其余动作均为执行类', () => {
    for (const action of ['open', 'close', 'run', 'call']) {
      expect(isReadOnlyCapabilityCall('browser', { action })).toBe(false);
    }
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
