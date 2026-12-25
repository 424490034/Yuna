/**
 * 本地模型设置 → 外观语言选择测试：选择 English 立即生效并持久化，切换后界面文案跟随。
 */
import type { ReactElement } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { I18nProvider } from '../../../../../agent-chat/src/i18n';
import { SettingsWorkspace } from '../components/studio/SettingsWorkspace';
import { LocalLlmLanguageSync } from '../i18n/LocalLlmLanguageSync';
import { READY_SNAPSHOT } from './helpers/localLlmTestUtils';

jest.mock('../apis/localLlmApi', () => ({
  localLlmApi: {
    apiServerStatus: jest.fn(async () => ({ running: false, port: null })),
    apiServerSettingsGet: jest.fn(async () => ({ port: 8765 })),
    apiServerStart: jest.fn(async () => ({ running: true, port: 8765 })),
    apiServerStop: jest.fn(async () => ({ running: false, port: null })),
    voiceStatus: jest.fn(async () => ({ whisperServer: null, ttsTool: null })),
  },
}));

jest.mock('../components/EngineDiagnosticsCard', () => ({
  EngineDiagnosticsCard: () => null,
}));
jest.mock('../components/studio/GlossaryCard', () => ({
  GlossaryCard: () => null,
}));
jest.mock('../components/studio/NetworkStorageSettings', () => ({
  NetworkStorageSettings: () => null,
}));
jest.mock('../components/studio/ModelImportSettings', () => ({
  ModelImportSettings: () => null,
}));

// 颜色方案监听桩：jsdom 无 MutationObserver 变化时保持默认
function SettingsHarness(): ReactElement {
  return (
    <I18nProvider>
      <LocalLlmLanguageSync />
      <SettingsWorkspace
        snapshot={READY_SNAPSHOT}
        onRefresh={() => undefined}
        onScan={() => undefined}
        scanning={false}
        onGoDeveloper={() => undefined}
      />
    </I18nProvider>
  );
}

describe('本地模型设置语言选择', () => {
  const originalShell = window.yunaShell;
  let language: string;
  let invoke: jest.Mock;

  beforeEach(() => {
    language = 'en';
    invoke = jest.fn(async (channel: string, ...args: unknown[]) => {
      if (channel === 'settings:get') {
        return { language };
      }
      if (channel === 'settings:set') {
        const patch = args[0] as { language?: string };
        if (patch.language) {
          language = patch.language;
        }
        return { ok: true };
      }
      return undefined;
    });
    window.yunaShell = {
      invoke,
      subscribeSettingsChanged: jest.fn(() => () => undefined),
    } as unknown as NonNullable<Window['yunaShell']>;
  });

  afterEach(() => {
    window.yunaShell = originalShell;
  });

  it('在设置 → 外观切换语言后立即生效并保存到宿主设置', async () => {
    render(<SettingsHarness />);

    // 初始语言来自宿主设置（English）
    fireEvent.click(await screen.findByRole('button', { name: 'Appearance' }));
    expect(await screen.findByText('Display language')).toBeInTheDocument();

    // 打开语言下拉并选择简体中文
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Display language' }));
    fireEvent.click(await screen.findByText('简体中文'));

    await waitFor(() => {
      expect(invoke).toHaveBeenCalledWith('settings:set', { language: 'zh-CN' });
    });
    expect(await screen.findByText('界面语言')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '外观' })).toBeInTheDocument();
    expect(screen.queryByText('Display language')).not.toBeInTheDocument();
  });
});
