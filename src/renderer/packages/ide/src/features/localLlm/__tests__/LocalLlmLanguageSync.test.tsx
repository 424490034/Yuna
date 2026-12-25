/**
 * 本地模型窗口语言同步测试：启动读取宿主设置语言，并跟随设置变更广播切换。
 */
import type { ReactElement } from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { I18nProvider, useI18n } from '../../../../../agent-chat/src/i18n';
import type { SettingsChangePayload } from '../../../../../agent-chat/src/hooks/settingsChangePatch';
import { LocalLlmLanguageSync } from '../i18n/LocalLlmLanguageSync';

// 设置变更广播监听器
type SettingsListener = (payload: SettingsChangePayload) => void;

// 测试探针：展示当前语言与一条本地模型窗口文案
function Probe(): ReactElement {
  const { locale, t } = useI18n();
  return (
    <>
      <span data-testid="locale">{locale}</span>
      <span data-testid="label">{t('llm.刷新状态')}</span>
    </>
  );
}

describe('LocalLlmLanguageSync', () => {
  const originalShell = window.yunaShell;
  let listener: SettingsListener | null = null;
  let invoke: jest.Mock;

  beforeEach(() => {
    listener = null;
    invoke = jest.fn(async () => ({ language: 'en' }));
    window.yunaShell = {
      invoke,
      subscribeSettingsChanged: (callback: SettingsListener) => {
        listener = callback;
        return jest.fn();
      },
    } as unknown as NonNullable<Window['yunaShell']>;
  });

  afterEach(() => {
    window.yunaShell = originalShell;
  });

  it('启动时按设置语言显示，并在广播后跟随切换', async () => {
    render(
      <I18nProvider>
        <LocalLlmLanguageSync />
        <Probe />
      </I18nProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('locale')).toHaveTextContent('en');
    });
    expect(invoke).toHaveBeenCalledWith('settings:get');
    expect(await screen.findByText('Refresh status')).toBeInTheDocument();

    invoke.mockResolvedValue({ language: 'zh-CN' });
    await act(async () => {
      listener?.({ domains: ['language'], path: 'language' });
    });

    await waitFor(() => {
      expect(screen.getByTestId('locale')).toHaveTextContent('zh-CN');
    });
    expect(await screen.findByText('刷新状态')).toBeInTheDocument();
  });

  it('忽略与语言无关的设置广播', async () => {
    render(
      <I18nProvider>
        <LocalLlmLanguageSync />
        <Probe />
      </I18nProvider>,
    );
    await waitFor(() => {
      expect(screen.getByTestId('locale')).toHaveTextContent('en');
    });
    const callsAfterBoot = invoke.mock.calls.length;

    await act(async () => {
      listener?.({ domains: ['models'], path: 'models' });
    });

    expect(invoke.mock.calls.length).toBe(callsAfterBoot);
    expect(screen.getByTestId('locale')).toHaveTextContent('en');
  });
});
