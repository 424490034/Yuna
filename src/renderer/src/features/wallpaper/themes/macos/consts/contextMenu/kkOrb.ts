import type { MacMenuItem } from '../../providers/ContextMenuProvider';
import { MacContextActionKeys } from './contextMenuKeys';

/** 固定位置选项 */
export const KKOrbFixedPositionOptions = [
  { label: '任务栏', value: false },
  { label: '屏幕(可拖动)', value: true },
] as const;

export type KKOrbFixedPositionOption =
  (typeof KKOrbFixedPositionOptions)[number];

/** 精灵球右键菜单 */
export const MacKKOrbMenus: MacMenuItem[] = [
  /** 固定位置 */
  {
    label: '固定位置',
    children: KKOrbFixedPositionOptions.map(
      (opt): MacMenuItem => ({
        label: opt.label,
        action: MacContextActionKeys.KKOrbFixedPositionChange,
        payload: String(opt.value),
      }),
    ),
  },
];
