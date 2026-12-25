// info Windows 任务栏未读角标 SVG 构建测试（纯字符串函数，不依赖 electron 运行时）

import { buildWindowsUnreadOverlaySvg, computeMovedWindowBounds } from '../manage';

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

describe('computeMovedWindowBounds', () => {
  // info 位移按光标增量平移窗口，宽高保持不变
  it('按增量平移并保留宽高', () => {
    expect(computeMovedWindowBounds({ x: 100, y: 60, width: 900, height: 600 }, 24, -18)).toEqual({
      x: 124,
      y: 42,
      width: 900,
      height: 600,
    });
  });

  // info 亚像素增量四舍五入，避免窗口坐标出现小数
  it('小数位移取整', () => {
    expect(computeMovedWindowBounds({ x: 0, y: 0, width: 10, height: 10 }, 1.4, -2.6)).toEqual({
      x: 1,
      y: -3,
      width: 10,
      height: 10,
    });
  });
});
