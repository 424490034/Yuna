import { localized } from '../../i18n';
import {
  DEFAULT_DASHBOARD_LAYOUT,
  TILE_LABELS,
  type DashboardLayoutItem,
  type DashboardPresetId,
  type DashboardTileId,
} from './constants';

/** 预设标题 */
export const PRESET_LABELS: Record<DashboardPresetId, string> = localized({
  all: "Show all",
  taskFocus: "Task priority",
  speedFocus: "Speed priority",
  compact: "Compact mode",
});

/**
 * 构建布局项
 * @param i 磁贴标识
 * @param x 起始列
 * @param y 起始行
 * @param w 宽度
 * @param h 高度
 * @returns 布局项
 */
const tile = (
  i: DashboardTileId,
  x: number,
  y: number,
  w: number,
  h: number,
): DashboardLayoutItem => ({ i, x, y, w, h, minW: 1, minH: 1 });

/** 预设布局（仅包含可见磁贴，其余沿用默认布局） */
const PRESET_LAYOUTS: Record<DashboardPresetId, DashboardLayoutItem[]> = {
  all: DEFAULT_DASHBOARD_LAYOUT,
  taskFocus: [
    tile('engine', 0, 0, 1, 1),
    tile('speedLimit', 1, 0, 1, 1),
    tile('active', 2, 0, 2, 1),
    tile('tasks', 0, 1, 2, 2),
    tile('nat', 2, 1, 2, 2),
  ],
  speedFocus: [
    tile('speedDown', 0, 0, 2, 2),
    tile('speedUp', 2, 0, 2, 2),
    tile('speedLimit', 0, 2, 1, 1),
    tile('active', 1, 2, 1, 1),
    tile('transfer', 2, 2, 2, 1),
  ],
  compact: [
    tile('engine', 0, 0, 1, 1),
    tile('speedLimit', 1, 0, 1, 1),
    tile('speedDown', 2, 0, 1, 1),
    tile('speedUp', 3, 0, 1, 1),
    tile('active', 0, 1, 2, 1),
    tile('transfer', 2, 1, 2, 1),
    tile('tasks', 0, 2, 2, 1),
    tile('nat', 2, 2, 2, 1),
    tile('activity', 0, 3, 4, 1),
  ],
};

/** 预设可见磁贴 */
const PRESET_VISIBLE: Record<DashboardPresetId, DashboardTileId[]> = {
  all: Object.keys(TILE_LABELS) as DashboardTileId[],
  taskFocus: ['engine', 'speedLimit', 'active', 'tasks', 'nat'],
  speedFocus: ['speedLimit', 'speedDown', 'speedUp', 'active', 'transfer'],
  compact: Object.keys(TILE_LABELS) as DashboardTileId[],
};

/** 布局预设定义 */
export interface DashboardPreset {
  /** 预设标识 */
  id: DashboardPresetId;
  /** 预设标题 */
  label: string;
  /** 可见磁贴 */
  visible: DashboardTileId[];
  /** 预设布局 */
  layout: DashboardLayoutItem[];
}

/** 全部预设 */
export const PRESETS: Record<DashboardPresetId, DashboardPreset> = {
  all: {
    id: 'all',
    label: PRESET_LABELS.all,
    visible: PRESET_VISIBLE.all,
    layout: PRESET_LAYOUTS.all,
  },
  taskFocus: {
    id: 'taskFocus',
    label: PRESET_LABELS.taskFocus,
    visible: PRESET_VISIBLE.taskFocus,
    layout: PRESET_LAYOUTS.taskFocus,
  },
  speedFocus: {
    id: 'speedFocus',
    label: PRESET_LABELS.speedFocus,
    visible: PRESET_VISIBLE.speedFocus,
    layout: PRESET_LAYOUTS.speedFocus,
  },
  compact: {
    id: 'compact',
    label: PRESET_LABELS.compact,
    visible: PRESET_VISIBLE.compact,
    layout: PRESET_LAYOUTS.compact,
  },
};

/** 预设展示顺序 */
export const PRESET_ORDER: DashboardPresetId[] = [
  'all',
  'taskFocus',
  'speedFocus',
  'compact',
];

/**
 * 构建预设完整布局
 * 预设未覆盖的磁贴沿用默认布局，保证布局项完整
 * @param presetId 预设标识
 * @returns 完整布局
 */
export const buildPresetLayout = (
  presetId: DashboardPresetId,
): DashboardLayoutItem[] => {
  const preset = PRESETS[presetId];
  const presetMap = new Map(preset.layout.map((item) => [item.i, item]));
  return DEFAULT_DASHBOARD_LAYOUT.map((item) => {
    const found = presetMap.get(item.i);
    return found ? { ...found } : { ...item };
  });
};

/**
 * 匹配当前布局预设
 * 同时校验可见磁贴与几何布局，避免同可见集合的预设互相误判
 * @param layout 当前布局
 * @param visibleIds 可见磁贴
 * @returns 匹配到的预设，未匹配返回 null
 */
export const matchDashboardPreset = (
  layout: DashboardLayoutItem[],
  visibleIds: DashboardTileId[],
): DashboardPresetId | null => {
  const visibleSet = new Set(visibleIds);
  const layoutMap = new Map(layout.map((item) => [item.i, item]));

  for (const presetId of PRESET_ORDER) {
    const preset = PRESETS[presetId];
    if (
      preset.visible.length !== visibleSet.size ||
      !preset.visible.every((id) => visibleSet.has(id))
    ) {
      continue;
    }

    const expected = buildPresetLayout(presetId);
    const matched = expected
      .filter((item) => visibleSet.has(item.i))
      .every((item) => {
        const current = layoutMap.get(item.i);
        return (
          current !== undefined &&
          current.x === item.x &&
          current.y === item.y &&
          current.w === item.w &&
          current.h === item.h
        );
      });

    if (matched) {
      return presetId;
    }
  }

  return null;
};
