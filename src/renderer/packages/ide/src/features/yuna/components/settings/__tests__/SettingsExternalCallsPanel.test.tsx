// info 独立「外部调用」设置页契约测试：引擎/登录态切换与 Relay 引导
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import React from 'react';

import type { CapabilitySettings } from '../../../../../../../agent-chat/src/vendor/shared/ide/capabilitySettings';
import { normalizeCapabilitySettings } from '../../../../../../../agent-chat/src/vendor/shared/ide/capabilitySettings';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n';
import { SettingsExternalCallsPanel } from '../../../../../../../agent-chat/src/components/settings/external/SettingsExternalCallsPanel';

/** Relay RPC 替身 */
const relayRequest = jest.fn();

jest.mock('../../../../../../../agent-chat/src/apis/browserRelay', () => ({
  useBrowserRelayRpc: () => [{}, relayRequest],
}));

/** 默认能力设置 */
const DEFAULT_VALUE: CapabilitySettings = {
  browserEngine: 'builtin',
  externalBrowserMode: 'auto',
  relayBrowser: 'auto',
  useDedicatedProfile: false,
};

/** Relay 状态替身 */
const RELAY_STATUS = {
  service: { url: 'http://127.0.0.1:9224', running: true, connected: false },
  extension: { installed: false, dir: 'C:\\Yuna\\browser-relay\\extension', needsUpdate: false },
  browser: { kind: 'chrome', label: 'Google Chrome', exePath: 'C:\\chrome.exe', extensionsUrl: 'chrome://extensions/' },
  engineVersion: '19.2.1',
};

/** 渲染面板 */
function renderPanel(
  value: CapabilitySettings = DEFAULT_VALUE,
  onChange: (next: CapabilitySettings) => void = () => undefined,
) {
  return render(
    <I18nProvider>
      <SettingsExternalCallsPanel value={value} onChange={onChange} />
    </I18nProvider>,
  );
}

describe('SettingsExternalCallsPanel', () => {
  beforeEach(() => {
    relayRequest.mockReset();
    relayRequest.mockResolvedValue({ data: { ok: true, status: RELAY_STATUS } });
  });

  it('切换外置浏览器时回调新引擎', () => {
    const onChange = jest.fn();
    renderPanel(DEFAULT_VALUE, onChange);
    fireEvent.click(screen.getByRole('radio', { name: /外置浏览器/ }));
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ browserEngine: 'external' }),
    );
  });

  it('外置 + 自动模式展示 Relay 引导与安装入口', async () => {
    renderPanel({
      ...DEFAULT_VALUE,
      browserEngine: 'external',
      externalBrowserMode: 'auto',
    });
    await waitFor(() => expect(relayRequest).toHaveBeenCalled());
    expect(screen.getByText('常用浏览器连接')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '安装扩展' })).toBeInTheDocument();
  });

  it('点击安装扩展调用 Relay RPC', async () => {
    renderPanel({
      ...DEFAULT_VALUE,
      browserEngine: 'external',
      externalBrowserMode: 'auto',
    });
    await waitFor(() => expect(relayRequest).toHaveBeenCalled());
    fireEvent.click(screen.getByRole('button', { name: '安装扩展' }));
    await waitFor(() =>
      expect(relayRequest).toHaveBeenCalledWith({ data: { action: 'installV2' } }),
    );
  });

  it('仅 Yuna 专用配置时不展示 Relay 引导', async () => {
    renderPanel({
      ...DEFAULT_VALUE,
      browserEngine: 'external',
      externalBrowserMode: 'dedicated',
    });
    await waitFor(() => expect(relayRequest).toHaveBeenCalled());
    expect(screen.queryByText('常用浏览器连接')).not.toBeInTheDocument();
  });

  it('切换到专用配置同时回写镜像开关，归一后不会弹回常用浏览器', () => {
    const onChange = jest.fn();
    renderPanel(
      {
        ...DEFAULT_VALUE,
        browserEngine: 'external',
        externalBrowserMode: 'auto',
        useDedicatedProfile: false,
      },
      onChange
    );
    fireEvent.click(screen.getByRole('radio', { name: /仅 Yuna 专用配置/ }));
    const next = onChange.mock.calls[0]?.[0] as CapabilitySettings;
    expect(next).toMatchObject({
      externalBrowserMode: 'dedicated',
      useDedicatedProfile: true,
    });
    expect(normalizeCapabilitySettings(next)).toMatchObject({
      externalBrowserMode: 'dedicated',
      useDedicatedProfile: true,
    });
  });
});
