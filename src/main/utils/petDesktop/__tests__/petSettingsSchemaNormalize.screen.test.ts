/**
 * petSettingsSchemaNormalize.screen — 自定义屏幕坐标规范化测试。
 * @jest-environment node
 */
import { normalizePetInstance } from '../petSettingsSchemaNormalize';

describe('normalizePetInstance 自定义屏幕坐标', () => {
  it('保留有限 screenX/screenY 并取整', () => {
    const instance = normalizePetInstance({
      id: 'main',
      position: { corner: 'top-right', marginX: 24, marginY: 100, screenX: 3254.4, screenY: 590.6 },
    });
    expect(instance.position.screenX).toBe(3254);
    expect(instance.position.screenY).toBe(591);
  });

  it('非数字坐标不写入，保持贴角回退', () => {
    const instance = normalizePetInstance({
      id: 'main',
      position: { corner: 'top-right', marginX: 24, marginY: 100, screenX: 'bad', screenY: null },
    });
    expect(instance.position.screenX).toBeUndefined();
    expect(instance.position.screenY).toBeUndefined();
  });

  it('null 与空字符串不会被 Number 转成 0', () => {
    const nullX = normalizePetInstance({
      id: 'main',
      position: { corner: 'top-right', marginX: 24, marginY: 100, screenX: null, screenY: 500 },
    });
    const emptyY = normalizePetInstance({
      id: 'main',
      position: { corner: 'top-right', marginX: 24, marginY: 100, screenX: 500, screenY: '' },
    });
    expect(nullX.position.screenX).toBeUndefined();
    expect(nullX.position.screenY).toBeUndefined();
    expect(emptyY.position.screenX).toBeUndefined();
    expect(emptyY.position.screenY).toBeUndefined();
  });
});
