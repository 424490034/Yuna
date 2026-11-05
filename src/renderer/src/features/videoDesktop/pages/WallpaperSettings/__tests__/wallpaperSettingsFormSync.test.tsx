// info 壁纸设置表单同步测试：保存 payload 剔除生效窗口、保存后跳过回灌、快捷键草稿统一提交
import React, { useEffect } from 'react';
import { act, render, waitFor } from '@testing-library/react';
import {
  WallpaperShortcutDraftProvider,
  useWallpaperShortcutDraft,
} from '../components/WallpaperShortcutDraftContext';
import { buildSavePayload, resolveFormSyncPayload } from '../index';
import {
  DefaultWallpaperAttachConfig,
  WallpaperAttachConfigType,
} from '../../../../../../../main/utils/nodeServer/types/desktopWallpaper/wallpaperAttachConfig';

// info 构造测试配置
const buildConfig = (
  overrides: Partial<WallpaperAttachConfigType> = {},
): WallpaperAttachConfigType => ({
  ...DefaultWallpaperAttachConfig,
  ...overrides,
});

// info 草稿注册测试夹具
type DraftHarnessProps = {
  // info 草稿收集器
  collector: () => Promise<void>;
};

// info 注册草稿收集器的最小组件
const DraftHarness = ({ collector }: DraftHarnessProps) => {
  const { register } = useWallpaperShortcutDraft();

  useEffect(() => register(collector), [collector, register]);

  return null;
};

describe('buildSavePayload', () => {
  it('剔除生效窗口字段,当表单仍持有旧生效窗口快照时', () => {
    const payload = buildSavePayload(
      buildConfig({
        shortcutScopeAll: false,
        shortcutScopeWindows: ['old-window'],
        aboveIcons: false,
      }),
      null,
    );

    expect(payload).not.toHaveProperty('shortcutScopeAll');
    expect(payload).not.toHaveProperty('shortcutScopeWindows');
    expect(payload.aboveIcons).toBe(false);
  });

  it('保留强制配置值,当配置命中强制规则时', () => {
    const payload = buildSavePayload(
      buildConfig({ aboveIcons: true, forwardMouseInput: true }),
      null,
    );

    expect(payload.forwardMouseInput).toBe(false);
  });
});

describe('resolveFormSyncPayload', () => {
  it('跳过回灌,当保存动作后的跳过标记为真时', () => {
    expect(
      resolveFormSyncPayload(
        true,
        buildConfig({ shortcutScopeAll: false, aboveIcons: false }),
      ),
    ).toBeNull();
  });

  it('正常回灌且剔除生效窗口字段,当跳过标记为假时', () => {
    const payload = resolveFormSyncPayload(
      false,
      buildConfig({
        shortcutScopeAll: false,
        shortcutScopeWindows: ['w1'],
        aboveIcons: false,
      }),
    );

    expect(payload).not.toHaveProperty('shortcutScopeAll');
    expect(payload).not.toHaveProperty('shortcutScopeWindows');
    expect(payload?.aboveIcons).toBe(false);
  });
});

describe('WallpaperShortcutDraftProvider', () => {
  it('统一提交已注册草稿收集器一次,当调用 submitAll 时', async () => {
    const collector = jest.fn().mockResolvedValue(undefined);
    let submitAll: (() => Promise<void>) | null = null;

    render(
      <WallpaperShortcutDraftProvider
        onReady={(fn) => {
          submitAll = fn;
        }}
      >
        <DraftHarness collector={collector} />
      </WallpaperShortcutDraftProvider>,
    );

    await waitFor(() => {
      expect(submitAll).not.toBeNull();
    });

    await act(async () => {
      await submitAll?.();
    });

    expect(collector).toHaveBeenCalledTimes(1);
  });
});
