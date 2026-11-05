// info 壁纸设置表单同步测试：保存 payload 剔除生效窗口、保存后跳过回灌、快捷键草稿统一提交
import React, { useEffect } from 'react';
import { fireEvent, render, screen, waitFor, act } from '@testing-library/react';
import {
  WallpaperShortcutDraftProvider,
  useWallpaperShortcutDraft,
} from '../components/WallpaperShortcutDraftContext';
import { WallpaperSettingsPage } from '../index';
import { buildSavePayload } from '../utils/formSync';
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

// info 快捷键草稿统一提交桩
const mockSubmitAll = jest.fn(async () => {});

// info 壁纸附加配置上下文桩
type MockAttachConfigContext = {
  // info 当前附加配置
  attachConfig: WallpaperAttachConfigType;
  // info 加载状态
  loading: boolean;
  // info 重建状态
  rebuilding: boolean;
  // info Windows 版本
  winVersion: null;
  // info 保存配置
  handleSaveConfig: jest.Mock<
    Promise<void>,
    [Partial<WallpaperAttachConfigType>]
  >;
  // info 应用配置
  handleApplyConfig: jest.Mock<
    Promise<void>,
    [Partial<WallpaperAttachConfigType>]
  >;
  // info 刷新配置
  refreshConfig: jest.Mock;
  // info 诊断
  handleDiagnostic: jest.Mock;
};

// info 可变上下文状态，测试内直接改字段并 rerender 模拟远端快照
const mockContextState: MockAttachConfigContext = {
  attachConfig: buildConfig(),
  loading: false,
  rebuilding: false,
  winVersion: null,
  handleSaveConfig: jest.fn(),
  handleApplyConfig: jest.fn(),
  refreshConfig: jest.fn(),
  handleDiagnostic: jest.fn(),
};

jest.mock('../../../providers/useWallpaperAttachConfig', () => ({
  useWallpaperAttachConfigContext: () => mockContextState,
}));

jest.mock('../../../../../hooks/useMessage', () => ({
  useMessage: () => ({
    success: jest.fn(),
    error: jest.fn(),
    info: jest.fn(),
    warning: jest.fn(),
    loading: jest.fn(),
    open: jest.fn(),
    confirm: jest.fn(),
  }),
}));

// info 字段区桩：暴露一个可编辑表单字段，并注册快捷键草稿统一提交函数
jest.mock('../components/WallpaperSettingsFields', () => {
  const ReactActual = jest.requireActual<typeof import('react')>('react');
  const AntdForm = jest.requireActual<typeof import('antd')>('antd').Form;

  return {
    WallpaperSettingsFields: (props: {
      onDraftSubmitReady?: (submitAll: () => Promise<void>) => void;
    }) => {
      ReactActual.useEffect(() => {
        props.onDraftSubmitReady?.(mockSubmitAll);
      }, [props.onDraftSubmitReady]);

      return ReactActual.createElement(
        AntdForm.Item,
        { name: 'windowTransparency', label: '透明度' },
        ReactActual.createElement('input', {
          'data-testid': 'transparency-input',
        }),
      );
    },
  };
});

jest.mock('../components/DiagnosticPanel', () => ({
  DiagnosticPanel: () => null,
}));

// info 原始 MessageChannel，测试结束后恢复
const originalMessageChannel = globalThis.MessageChannel;

// info 测试用 MessageChannel：用 setTimeout 模拟消息投递，避免真实端口挂起 Jest
class TestMessageChannel {
  // info 接收端
  port1 = { onmessage: null as (() => void) | null };
  // info 发送端
  port2 = {
    postMessage: () => {
      setTimeout(() => this.port1.onmessage?.(), 0);
    },
  };
}

beforeAll(() => {
  globalThis.MessageChannel =
    TestMessageChannel as unknown as typeof MessageChannel;
});

afterAll(() => {
  globalThis.MessageChannel = originalMessageChannel;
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

beforeEach(() => {
  mockContextState.attachConfig = buildConfig();
  mockContextState.handleSaveConfig.mockReset();
  mockContextState.handleSaveConfig.mockResolvedValue(undefined);
  mockContextState.handleApplyConfig.mockReset();
  mockContextState.handleApplyConfig.mockResolvedValue(undefined);
  mockSubmitAll.mockClear();
});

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

describe('WallpaperSettingsPage 保存流程', () => {
  it('保存时提交草稿且 payload 剔除生效窗口,保存后的远端快照不覆盖用户修改', async () => {
    const { rerender } = render(<WallpaperSettingsPage />);

    const input = screen.getByTestId('transparency-input') as HTMLInputElement;
    fireEvent.change(input, { target: { value: '123' } });
    expect(input.value).toBe('123');

    fireEvent.click(screen.getByRole('button', { name: '保存配置' }));

    await waitFor(() => {
      expect(mockContextState.handleSaveConfig).toHaveBeenCalledTimes(1);
    });
    expect(mockSubmitAll).toHaveBeenCalledTimes(1);

    const payload = mockContextState.handleSaveConfig.mock.calls[0][0];
    expect(payload).not.toHaveProperty('shortcutScopeAll');
    expect(payload).not.toHaveProperty('shortcutScopeWindows');
    expect(String(payload.windowTransparency)).toBe('123');

    // info 保存成功后远端返回新快照引用
    mockContextState.attachConfig = buildConfig({ windowTransparency: 10 });
    rerender(<WallpaperSettingsPage />);

    await waitFor(() => {
      expect(input.value).toBe('123');
    });

    // info 跳过标记被消费后,后续真实变更仍会回灌
    mockContextState.attachConfig = buildConfig({ windowTransparency: 55 });
    rerender(<WallpaperSettingsPage />);

    await waitFor(() => {
      expect(input.value).toBe('55');
    });
  });

  it('保存请求进行中保存与应用按钮均禁用且保存按钮展示 loading', async () => {
    const deferred: { resolve: (() => void) | null } = { resolve: null };
    mockContextState.handleSaveConfig.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          deferred.resolve = resolve;
        }),
    );

    render(<WallpaperSettingsPage />);

    const saveButton = screen.getByText('保存配置').closest('button');
    const applyButton = screen.getByText('应用配置（重建窗口）').closest('button');
    expect(saveButton).not.toBeNull();
    expect(applyButton).not.toBeNull();

    await act(async () => {
      fireEvent.click(saveButton as HTMLButtonElement);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(mockContextState.handleSaveConfig).toHaveBeenCalledTimes(1);
    expect(saveButton).toBeDisabled();
    expect(applyButton).toBeDisabled();
    expect(saveButton?.className).toContain('ant-btn-loading');

    await act(async () => {
      deferred.resolve?.();
      await Promise.resolve();
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(saveButton).not.toBeDisabled();
      expect(applyButton).not.toBeDisabled();
    });
  });

  it('请求超过兜底时长未回落时仍保留用户修改,请求结算后外部变更正常回灌', async () => {
    jest.useFakeTimers();
    const deferred: { resolve: (() => void) | null } = { resolve: null };
    // info 手动控制保存请求的完成时机
    mockContextState.handleSaveConfig.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          deferred.resolve = resolve;
        }),
    );

    const { rerender, unmount } = render(<WallpaperSettingsPage />);

    try {
      const input = screen.getByTestId(
        'transparency-input',
      ) as HTMLInputElement;
      fireEvent.change(input, { target: { value: '123' } });

      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: '保存配置' }));
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(mockContextState.handleSaveConfig).toHaveBeenCalledTimes(1);

      // info 请求仍 pending 时推进超过兜底时长
      await act(async () => {
        jest.advanceTimersByTime(4000);
      });

      // info 请求期间远端快照回流,守卫仍生效
      mockContextState.attachConfig = buildConfig({ windowTransparency: 10 });
      rerender(<WallpaperSettingsPage />);
      expect(input.value).toBe('123');

      // info 请求结算,兜底定时器此时才启动
      await act(async () => {
        deferred.resolve?.();
        await Promise.resolve();
        await Promise.resolve();
      });

      // info 守卫已被消费,后续真实变更正常回灌
      mockContextState.attachConfig = buildConfig({ windowTransparency: 55 });
      rerender(<WallpaperSettingsPage />);
      expect(input.value).toBe('55');
    } finally {
      unmount();
      jest.useRealTimers();
    }
  });
});
