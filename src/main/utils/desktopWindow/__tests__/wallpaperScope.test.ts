import {
  getWallpaperWindowIds,
  isWallpaperScopeMatched,
  normalizeWallpaperScope,
} from '../wallpaperScope';
import { createLegacyWallpaperDisplayId } from '../wallpaperDisplayId';
import type { DesktopVideoPlayControlType } from '../../nodeServer/types/desktopWallpaper/desktopVideoPlayControl';

const buildControl = (
  wallpaperIds?: string[],
): DesktopVideoPlayControlType =>
  ({
    wallpaperIds,
  }) as DesktopVideoPlayControlType;

it('期望返回 undefined,当生效范围未传入时', () => {
  expect(normalizeWallpaperScope()).toBeUndefined();
  expect(normalizeWallpaperScope(undefined)).toBeUndefined();
});

it('期望返回单元素数组,当生效范围传入单个ID时', () => {
  expect(normalizeWallpaperScope('id-1')).toEqual(['id-1']);
});

it('期望返回原数组,当生效范围传入数组时', () => {
  expect(normalizeWallpaperScope(['id-1', 'id-2'])).toEqual(['id-1', 'id-2']);
});

it('期望返回当前窗口ID与旧版索引ID,当获取指定序号壁纸窗口候选ID时', () => {
  const ids = getWallpaperWindowIds(buildControl(['stable-0', 'stable-1']), 1);

  expect(ids).toContain('stable-1');
  expect(ids).toContain(createLegacyWallpaperDisplayId(1));
});

it('期望返回旧版索引ID,当控制器未持久化窗口ID时', () => {
  const ids = getWallpaperWindowIds(buildControl(undefined), 0);

  expect(ids).toEqual([createLegacyWallpaperDisplayId(0)]);
});

it('期望全部生效,当生效范围未限定时', () => {
  expect(isWallpaperScopeMatched(undefined, ['id-1'])).toBe(true);
});

it('期望不命中生效,当生效范围为空数组时', () => {
  expect(isWallpaperScopeMatched([], ['id-1'])).toBe(false);
});

it('期望命中生效,当窗口ID存在于生效范围中时', () => {
  expect(isWallpaperScopeMatched(['id-2'], ['id-1', 'id-2'])).toBe(true);
});

it('期望不命中生效,当窗口ID不存在于生效范围中时', () => {
  expect(isWallpaperScopeMatched(['id-3'], ['id-1', 'id-2'])).toBe(false);
});
