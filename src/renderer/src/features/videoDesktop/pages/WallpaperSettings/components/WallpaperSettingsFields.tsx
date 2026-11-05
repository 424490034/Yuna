import React from 'react';
import type { WallpaperAttachConfigType } from '../../../../../../../main/utils/nodeServer/types/desktopWallpaper/wallpaperAttachConfig';
import type {
  computeDisabledState,
  computeVisibility,
} from '../utils/configConstraints';
import { DesktopLayerConfig } from './DesktopLayerConfig';
import { WindowAppearanceConfig } from './WindowAppearanceConfig';
import { WallpaperPatternConfig } from './WallpaperPatternConfig';
import { SmartPerformanceConfig } from './SmartPerformanceConfig';
import { AutoPauseConfig } from './AutoPauseConfig';
import { WallpaperVolumeConfig } from './WallpaperVolumeConfig';
import { TaskbarAccentConfig } from './TaskbarAccentConfig';
import { TaskbarInsetsConfig } from './TaskbarInsetsConfig';
import { WallpaperShortcutConfig } from './WallpaperShortcutConfig';

// info 壁纸设置字段区 Props
type WallpaperSettingsFieldsProps = {
  // info 当前编辑配置
  config: WallpaperAttachConfigType;
  // info 配置项可见性
  visibility: ReturnType<typeof computeVisibility>;
  // info 配置项禁用状态
  disabledState: ReturnType<typeof computeDisabledState>;
  // info 向上暴露快捷键草稿统一提交函数
  onDraftSubmitReady: (submitAll: () => Promise<void>) => void;
};

// info 壁纸设置字段区：汇聚各配置分组并接线快捷键草稿提交
export const WallpaperSettingsFields: React.FC<
  WallpaperSettingsFieldsProps
> = ({ config, visibility, disabledState, onDraftSubmitReady }) => {
  return (
    <>
      <WallpaperPatternConfig
        config={config}
        visibility={visibility}
        disabledState={disabledState}
      />
      <DesktopLayerConfig config={config} disabledState={disabledState} />
      <WindowAppearanceConfig
        config={config}
        visibility={visibility}
        disabledState={disabledState}
      />
      <SmartPerformanceConfig
        config={config}
        visibility={visibility}
        disabledState={disabledState}
      />
      <AutoPauseConfig
        config={config}
        visibility={visibility}
        disabledState={disabledState}
      />
      <WallpaperVolumeConfig
        config={config}
        visibility={visibility}
        disabledState={disabledState}
      />
      <TaskbarAccentConfig
        visibility={visibility}
        disabledState={disabledState}
      />
      <TaskbarInsetsConfig
        visibility={visibility}
        disabledState={disabledState}
      />
      <WallpaperShortcutConfig onDraftSubmitReady={onDraftSubmitReady} />
    </>
  );
};
