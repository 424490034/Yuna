// info 「外部调用」设置页三 tab 契约测试：浏览器 / 语音合成 / 语音识别
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import React from 'react';

import type { CapabilitySettings } from '../../../../../../../agent-chat/src/vendor/shared/ide/capabilitySettings';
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

/** 渲染面板 */
function renderPanel() {
  return render(
    <I18nProvider>
      <SettingsExternalCallsPanel value={DEFAULT_VALUE} onChange={() => undefined} shell={null} />
    </I18nProvider>,
  );
}

describe('SettingsExternalCallsPanel 三 tab 结构', () => {
  beforeEach(() => {
    relayRequest.mockReset();
    relayRequest.mockResolvedValue({ data: { ok: true } });
  });

  it('渲染三个 tab：浏览器 / 语音合成 / 语音识别（电脑 tab 已下线）', () => {
    renderPanel();
    const tabs = screen.getAllByRole('tab').map((tab) => tab.textContent);
    expect(tabs).toEqual(['浏览器', '语音合成', '语音识别']);
    expect(screen.queryByRole('tab', { name: '电脑' })).not.toBeInTheDocument();
  });

  it('默认激活浏览器 tab，展示浏览器引擎配置', () => {
    renderPanel();
    expect(screen.getByRole('tab', { name: '浏览器' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('radio', { name: /内置浏览器/ })).toBeInTheDocument();
  });

  it('切到语音合成 tab 展示引擎选择', () => {
    renderPanel();
    fireEvent.click(screen.getByRole('tab', { name: '语音合成' }));
    expect(screen.getByLabelText('合成引擎')).toBeInTheDocument();
  });

  it('切到语音识别 tab 展示识别引擎选择', () => {
    renderPanel();
    fireEvent.click(screen.getByRole('tab', { name: '语音识别' }));
    expect(screen.getByLabelText('识别引擎')).toBeInTheDocument();
  });
});
