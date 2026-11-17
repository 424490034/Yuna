/**
 * @jest-environment node
 */
// info 坐标用例：显示器解析、显式选择、窗口归属、区域裁剪与截图坐标帧一致性

import {
  createCaptureFrame,
  findDisplayForRect,
  normalizeRegion,
  parseDisplays,
  resolveDisplay,
} from '../coordinates';
import { DesktopError } from '../errors';

/** 主显示器原始数据 */
const PRIMARY = {
  device: '\\\\.\\DISPLAY1',
  primary: true,
  x: 0,
  y: 0,
  width: 3840,
  height: 2160,
  workX: 0,
  workY: 0,
  workWidth: 3840,
  workHeight: 2120,
  scaleFactor: 1,
};

/** 副显示器原始数据（位于主显示器上方） */
const SECONDARY = {
  device: '\\\\.\\DISPLAY2',
  primary: false,
  x: 0,
  y: -1080,
  width: 2560,
  height: 1080,
  workX: 0,
  workY: -1080,
  workWidth: 2560,
  workHeight: 1040,
  scaleFactor: 1.5,
};

describe('parseDisplays', () => {
  it('解析设备名、主次关系与坐标', () => {
    const displays = parseDisplays([PRIMARY, SECONDARY]);

    expect(displays).toHaveLength(2);
    expect(displays[0]).toMatchObject({
      id: '\\\\.\\DISPLAY1',
      index: 0,
      primary: true,
      label: '显示器 1（主）',
      bounds: { x: 0, y: 0, width: 3840, height: 2160 },
      workArea: { x: 0, y: 0, width: 3840, height: 2120 },
      scaleFactor: 1,
    });
    expect(displays[1].primary).toBe(false);
    expect(displays[1].label).toBe('显示器 2');
    expect(displays[1].scaleFactor).toBe(1.5);
  });

  it('过滤非法显示器记录', () => {
    const displays = parseDisplays([
      PRIMARY,
      { device: '', primary: false, x: 0, y: 0, width: 0, height: 0 },
    ]);
    expect(displays).toHaveLength(1);
  });
});

describe('resolveDisplay', () => {
  const displays = parseDisplays([PRIMARY, SECONDARY]);

  it('显式设备名与序号均可选择', () => {
    expect(resolveDisplay(displays, '\\\\.\\DISPLAY2').id).toBe(
      '\\\\.\\DISPLAY2',
    );
    expect(resolveDisplay(displays, '1').id).toBe('\\\\.\\DISPLAY2');
    expect(resolveDisplay(displays, 1).id).toBe('\\\\.\\DISPLAY2');
  });

  it('未指定时默认主显示器', () => {
    expect(resolveDisplay(displays).id).toBe('\\\\.\\DISPLAY1');
  });

  it('显示器不存在时明确报错并列出可用标识', () => {
    expect(() => resolveDisplay(displays, '\\\\.\\DISPLAY9')).toThrow(
      DesktopError,
    );
    try {
      resolveDisplay(displays, '\\\\.\\DISPLAY9');
    } catch (error) {
      const desktopError = error as DesktopError;
      expect(desktopError.code).toBe('DISPLAY_NOT_FOUND');
      expect(desktopError.message).toContain('\\\\.\\DISPLAY9');
      expect(desktopError.hint).toContain('\\\\.\\DISPLAY1');
    }
  });
});

describe('findDisplayForRect', () => {
  const displays = parseDisplays([PRIMARY, SECONDARY]);

  it('按最大交叉面积归属显示器', () => {
    expect(
      findDisplayForRect(displays, { x: 100, y: -1000, width: 400, height: 300 })
        ?.id,
    ).toBe('\\\\.\\DISPLAY2');
    expect(
      findDisplayForRect(displays, { x: 100, y: 100, width: 400, height: 300 })
        ?.id,
    ).toBe('\\\\.\\DISPLAY1');
  });

  it('完全脱离所有显示器时返回 null', () => {
    expect(
      findDisplayForRect(displays, {
        x: -5000,
        y: -5000,
        width: 100,
        height: 100,
      }),
    ).toBeNull();
  });
});

describe('normalizeRegion', () => {
  const displays = parseDisplays([PRIMARY, SECONDARY]);
  const display = displays[0];

  it('合法相对区域原样返回', () => {
    expect(
      normalizeRegion(display, { x: 10, y: 20, width: 300, height: 200 }),
    ).toEqual({ x: 10, y: 20, width: 300, height: 200 });
  });

  it('超出显示器范围时拒绝而不是静默裁剪', () => {
    expect(() =>
      normalizeRegion(display, { x: 3800, y: 0, width: 100, height: 100 }),
    ).toThrow(DesktopError);
    try {
      normalizeRegion(display, { x: 0, y: 0, width: 0, height: 100 });
    } catch (error) {
      expect((error as DesktopError).code).toBe('INVALID_ARGUMENT');
    }
  });
});

describe('createCaptureFrame', () => {
  const displays = parseDisplays([PRIMARY, SECONDARY]);

  it('截图坐标帧始终为完整显示器像素尺寸', () => {
    const frame = createCaptureFrame(displays[0], { width: 400, height: 300 }, {
      x: 100,
      y: 200,
      width: 400,
      height: 300,
    });

    expect(frame.width).toBe(400);
    expect(frame.height).toBe(300);
    expect(frame.coordinateWidth).toBe(3840);
    expect(frame.coordinateHeight).toBe(2160);
    expect(frame.region).toEqual({ x: 100, y: 200, width: 400, height: 300 });
  });

  it('整屏截图坐标帧等于图像尺寸', () => {
    const frame = createCaptureFrame(displays[1], {
      width: 2560,
      height: 1080,
    });
    expect(frame.region).toBeNull();
    expect(frame.coordinateWidth).toBe(2560);
    expect(frame.coordinateHeight).toBe(1080);
  });
});
