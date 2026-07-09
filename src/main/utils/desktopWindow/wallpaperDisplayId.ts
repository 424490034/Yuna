import { createHash } from 'crypto';
import { base64Encode } from '../base64';

// info 基于显示器物理特征生成稳定指纹
// info 使用分辨率+缩放因子+是否内置+旋转角度+位置组合
// info 确保同一物理显示器在重装/重启后ID一致
// info 位置信息用于区分相同型号的多个显示器
export function createStableDisplayFingerprint(display: Electron.Display): string {
  const raw = [
    display.bounds.width,
    display.bounds.height,
    display.bounds.x,
    display.bounds.y,
    display.scaleFactor,
    display.internal ? '1' : '0',
    display.rotation,
  ].join('|');

  return createHash('sha256').update(raw).digest('hex').slice(0, 16);
}

// info 创建稳定的显示器壁纸窗口ID
// info 仅使用稳定指纹 不依赖display.id 确保重装后配置不丢失
export function createWallpaperDisplayId(display: Electron.Display): string {
  const fingerprint = createStableDisplayFingerprint(display);
  return base64Encode(`fp:${fingerprint}`);
}

// info 创建旧版本基于显示器索引的壁纸窗口ID
export function createLegacyWallpaperDisplayId(index: number): string {
  return base64Encode(`${index}`);
}

// info 按窗口索引获取当前控制器中的壁纸窗口ID
export function getWallpaperDisplayIdByIndex(
  wallpaperIds: string[] | undefined,
  index: number,
): string {
  return wallpaperIds?.[index] ?? createLegacyWallpaperDisplayId(index);
}
