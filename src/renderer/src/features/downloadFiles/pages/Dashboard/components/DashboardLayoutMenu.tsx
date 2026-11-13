import { t } from '../../../i18n';
import React, { useCallback, useMemo } from 'react';
import { LayoutDashboard } from 'lucide-react';
import type { MenuProps } from 'antd';
import {
  Toolbar,
  ToolbarButton,
  ToolbarGroup,
} from '../../../components/Shell/Toolbar';
import { DownloaderDropdown } from '../../../components/ui/Menu';
import {
  TILE_LABELS,
  canRemoveTile,
  type DashboardPresetId,
  type DashboardTileId,
} from '../constants';
import { PRESET_ORDER, PRESETS } from '../presets';

/** 布局菜单属性 */
export interface DashboardLayoutMenuProps {
  /** 当前预设 */
  activePreset: DashboardPresetId | null;
  /** 隐藏磁贴 */
  hidden: DashboardTileId[];
  /** 是否可撤销 */
  canUndo: boolean;
  /** 应用预设 */
  onApplyPreset: (presetId: DashboardPresetId) => void;
  /** 切换磁贴 */
  onToggleTile: (id: DashboardTileId) => void;
  /** 重置布局 */
  onReset: () => void;
  /** 撤销操作 */
  onUndo: () => void;
}

/**
 * 仪表盘布局菜单
 * 提供预设、重置、撤销与磁贴增删入口
 * @param props 菜单属性
 * @returns 布局菜单
 */
export const DashboardLayoutMenu: React.FC<DashboardLayoutMenuProps> = ({
  activePreset,
  hidden,
  canUndo,
  onApplyPreset,
  onToggleTile,
  onReset,
  onUndo,
}: DashboardLayoutMenuProps) => {
  // 菜单项
  const items = useMemo<MenuProps['items']>(() => {
    const presetItems: MenuProps['items'] = PRESET_ORDER.map((presetId) => ({
      key: `preset-${presetId}`,
      label: `${activePreset === presetId ? '●' : '○'} ${
        PRESETS[presetId].label
      }`,
    }));
    const visibleItems: MenuProps['items'] = (
      Object.keys(TILE_LABELS) as DashboardTileId[]
    )
      .filter((id) => !hidden.includes(id))
      .map((id) => ({
        key: `tile-${id}`,
        label: t("Remove {0}", { "0": TILE_LABELS[id] }),
        disabled: !canRemoveTile(hidden, id),
      }));
    const hiddenItems: MenuProps['items'] = (
      Object.keys(TILE_LABELS) as DashboardTileId[]
    )
      .filter((id) => hidden.includes(id))
      .map((id) => ({
        key: `tile-${id}`,
        label: t("Add {0}", { "0": TILE_LABELS[id] }),
      }));

    const result: NonNullable<MenuProps['items']> = [
      { type: 'group', label: t("Layout presets"), children: presetItems },
      { type: 'divider' },
      { key: 'reset', label: t("Reset layout") },
      { key: 'undo', label: t("Undo last layout action"), disabled: !canUndo },
      { type: 'divider' },
    ];
    if (visibleItems.length > 0) {
      result.push({
        type: 'group',
        label: t("Tile shown"),
        children: visibleItems,
      });
    }
    if (hiddenItems.length > 0) {
      result.push({
        type: 'group',
        label: t("Tile hidden"),
        children: hiddenItems,
      });
    }
    return result;
  }, [activePreset, canUndo, hidden]);

  // 菜单点击
  const handleSelect = useCallback(
    (key: string) => {
      if (key === 'reset') {
        onReset();
        return;
      }
      if (key === 'undo') {
        onUndo();
        return;
      }
      if (key.startsWith('preset-')) {
        onApplyPreset(key.replace('preset-', '') as DashboardPresetId);
        return;
      }
      if (key.startsWith('tile-')) {
        onToggleTile(key.replace('tile-', '') as DashboardTileId);
      }
    },
    [onApplyPreset, onReset, onToggleTile, onUndo],
  );

  return (
    <Toolbar>
      <ToolbarGroup>
        <DownloaderDropdown
          trigger={<ToolbarButton label={t("Layout")} icon={<LayoutDashboard />} />}
          items={items}
          onSelect={handleSelect}
          align="end"
        />
      </ToolbarGroup>
    </Toolbar>
  );
};
