// info Windows 任务栏未读角标 SVG 构建测试（纯字符串函数，不依赖 electron 运行时）

import { buildWindowsUnreadOverlaySvg } from '../manage';

describe('buildWindowsUnreadOverlaySvg', () => {
  // info 个位数角标：红圆底色 + 白描边 + 数字，字号 78
  it('个位数角标包含红圆底色、白描边与数字', () => {
    const svg = buildWindowsUnreadOverlaySvg(5);
    expect(svg).toContain('#ef4444');
    expect(svg).toContain('stroke="white"');
    expect(svg).toContain('>5<');
    expect(svg).toContain('font-size="78"');
  });

  // info 两位数角标字号降为 66
  it('两位数角标字号 66', () => {
    const svg = buildWindowsUnreadOverlaySvg(42);
    expect(svg).toContain('>42<');
    expect(svg).toContain('font-size="66"');
  });

  // info 99 以上封顶显示 99+，字号 54
  it('99 以上封顶显示 99+', () => {
    const svg = buildWindowsUnreadOverlaySvg(120);
    expect(svg).toContain('>99+<');
    expect(svg).toContain('font-size="54"');
  });

  // info 画布尺寸与视觉参数保持一致
  it('画布尺寸为 256', () => {
    const svg = buildWindowsUnreadOverlaySvg(1);
    expect(svg).toContain('width="256"');
    expect(svg).toContain('height="256"');
    expect(svg).toContain('viewBox="0 0 256 256"');
  });
});
