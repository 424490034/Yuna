// info 「外部调用」设置页四 tab 契约测试：浏览器 / 电脑 / 语音合成 / 语音识别
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import React from 'react';

import type { CapabilitySettings } from '../../../../../../../../../shared/ide/capabilitySettings';
import { I18nProvider } from '../../../i18n';
import { SettingsExternalCallsPanel } from '../external/SettingsExternalCallsPanel';

/** Relay RPC 替身 */
const relayRequest = jest.fn();

jest.mock('../../../apis/browserRelay', () => ({
  useBrowserRelayRpc: () => [{}, relayRequest],
}));

/** 默认能力设置 */
const DEFAULT_VALUE: CapabilitySettings = {
  browserEngine: 'builtin',
  externalBrowserMode: 'auto',
  computerEnabled: false,
};

/** 渲染面板 */
function renderPanel() {
  return render(
    <I18nProvider>
      <SettingsExternalCallsPanel value={DEFAULT_VALUE} onChange={() => undefined} shell={null} />
    </I18nProvider>,
  );
}

describe('SettingsExternalCallsPanel 四 tab 结构', () => {
  beforeEach(() => {
    relayRequest.mockReset();
    relayRequest.mockResolvedValue({ data: { ok: true } });
  });

  it('渲染四个 tab：浏览器 / 电脑 / 语音合成 / 语音识别', () => {
    renderPanel();
    const tabs = screen.getAllByRole('tab').map((tab) => tab.textContent);
    expect(tabs).toEqual(['浏览器', '电脑', '语音合成', '语音识别']);
  });

  it('默认激活浏览器 tab，展示浏览器引擎配置', () => {
    renderPanel();
    expect(screen.getByRole('tab', { name: '浏览器' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('radio', { name: /内置浏览器/ })).toBeInTheDocument();
  });

  it('切到电脑 tab 展示电脑操作开关', () => {
    renderPanel();
    fireEvent.click(screen.getByRole('tab', { name: '电脑' }));
    expect(screen.getByRole('switch', { name: /电脑操作/ })).toBeInTheDocument();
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
