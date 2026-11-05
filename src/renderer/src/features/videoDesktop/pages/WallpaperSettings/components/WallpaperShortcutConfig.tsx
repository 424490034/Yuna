import React, { useCallback, useMemo, useState } from 'react';
import { Select } from 'antd';
import { useWallpaperAttachConfigContext } from '../../../providers/useWallpaperAttachConfig';
import { useWallpaperWindowsQuery } from '../../../apis/window';
import { WallpaperShortcutList } from '../consts/wallpaperShortcut';
import {
  ALL_SCOPE_VALUE,
  buildShortcutScopeValue,
  resolveShortcutScopeChange,
} from '../utils/shortcutScope';
import { ShortcutConfigRow } from './ShortcutConfigRow';
import { WallpaperShortcutDraftProvider } from './WallpaperShortcutDraftContext';
import {
  ConfigControl,
  ConfigGroup,
  ConfigHint,
  ConfigItem,
  ConfigLabel,
  GroupDivider,
  GroupTitle,
} from './Styles';

// info 生效窗口下拉最大宽度
const SCOPE_SELECT_WIDTH = 240;

// info 壁纸全局快捷键配置组件 Props
type WallpaperShortcutConfigProps = {
  // info 向上暴露草稿统一提交函数
  onDraftSubmitReady?: (submitAll: () => Promise<void>) => void;
};

// info 壁纸全局快捷键配置组件
export const WallpaperShortcutConfig = ({
  onDraftSubmitReady,
}: WallpaperShortcutConfigProps) => {
  const { attachConfig, handleSaveConfig } = useWallpaperAttachConfigContext();

  // info 查询壁纸窗口列表
  const [{ data: windowsData, loading: windowsLoading }, fetchWindows] =
    useWallpaperWindowsQuery();

  // info 生效范围保存中
  const [scopeSaving, setScopeSaving] = useState(false);

  // info 壁纸窗口列表
  const windows = useMemo(() => {
    return windowsData?.windows ?? [];
  }, [windowsData]);

  // info 生效范围状态
  const scopeState = useMemo(() => {
    return {
      all: attachConfig.shortcutScopeAll !== false,
      windowIds: attachConfig.shortcutScopeWindows ?? [],
    };
  }, [attachConfig.shortcutScopeAll, attachConfig.shortcutScopeWindows]);

  // info 生效窗口下拉选项
  const scopeOptions = useMemo(() => {
    return [
      { label: '全部生效', value: ALL_SCOPE_VALUE },
      ...windows.map((item) => ({
        label: `窗口${item.index} (${item.resolution} × ${item.wallpaperName})`,
        value: item.wallpaperWindowId,
      })),
    ];
  }, [windows]);

  // info 生效窗口下拉选中值
  const scopeValue = useMemo(() => {
    return buildShortcutScopeValue(
      scopeState,
      windows.map((item) => item.wallpaperWindowId),
    );
  }, [scopeState, windows]);

  // info 变更生效窗口
  const handleScopeChange = useCallback(
    async (next: string[]) => {
      const nextState = resolveShortcutScopeChange(scopeState, next);

      // info 生效范围未变更时无需提交
      if (nextState.all === scopeState.all) {
        const currentIds = scopeState.windowIds.join(',');
        const nextIds = nextState.windowIds.join(',');
        if (currentIds === nextIds) {
          return;
        }
      }

      setScopeSaving(true);
      try {
        await handleSaveConfig({
          shortcutScopeAll: nextState.all,
          shortcutScopeWindows: nextState.windowIds,
        });
      } finally {
        setScopeSaving(false);
      }
    },
    [handleSaveConfig, scopeState],
  );

  // info 打开下拉时刷新壁纸窗口列表
  const handleScopeOpen = useCallback(() => {
    fetchWindows();
  }, [fetchWindows]);

  return (
    <WallpaperShortcutDraftProvider onReady={onDraftSubmitReady}>
      <ConfigGroup>
        <GroupTitle>全局快捷键</GroupTitle>
        <GroupDivider />
        {WallpaperShortcutList.map((item) => (
          <ShortcutConfigRow
            key={item.shortcutKey}
            shortcutKey={item.shortcutKey}
            name={item.name}
            desc={item.desc}
          />
        ))}
        <GroupDivider />
        <ConfigItem>
          <ConfigLabel>生效窗口</ConfigLabel>
          <ConfigControl>
            <Select
              mode="multiple"
              value={scopeValue}
              options={scopeOptions}
              loading={windowsLoading || scopeSaving}
              maxTagCount="responsive"
              placeholder="选择生效的壁纸窗口"
              popupMatchSelectWidth={false}
              onChange={handleScopeChange}
              onOpenChange={(open: boolean) => {
                if (open) {
                  handleScopeOpen();
                }
              }}
              style={{
                width: SCOPE_SELECT_WIDTH,
                maxWidth: SCOPE_SELECT_WIDTH,
              }}
            />
          </ConfigControl>
        </ConfigItem>
        <ConfigHint>
          生效窗口仅作用于播放控制类快捷键(播放/暂停、上一个、下一个、快进、后退)；
          选择「全部生效」将自动选中所有窗口，取消「全部生效」会清空已选窗口
        </ConfigHint>
      </ConfigGroup>
    </WallpaperShortcutDraftProvider>
  );
};
