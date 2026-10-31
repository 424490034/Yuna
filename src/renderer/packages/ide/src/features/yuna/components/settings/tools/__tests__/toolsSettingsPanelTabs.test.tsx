/**
 * ToolsSettingsPanel 默认 tab 与按需挂载测试
 * 覆盖：默认落在内置工具 / 未访问的编码 CLI 不挂载 / 切换后才挂载
 */
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import React from 'react';
import { MessageChannel as NodeMessageChannel } from 'worker_threads';
import { I18nProvider } from '../../../../i18n';
import { ToolsSettingsPanel } from '../ToolsSettingsPanel';

// info MessageChannel polyfill（jsdom 未提供，antd 组件需要）
if (typeof globalThis.MessageChannel === 'undefined') {
  globalThis.MessageChannel = NodeMessageChannel as unknown as typeof MessageChannel;
}

// info 各 tab 面板替身：以文本标记是否被挂载
jest.mock('../BuiltinToolsPanel', () => ({ BuiltinToolsPanel: () => <div>builtin-panel</div> }));
jest.mock('../../codeCli/SettingsCodeCliPanel', () => ({ SettingsCodeCliPanel: () => <div>codecli-panel</div> }));
jest.mock('../../SettingsLanguageServersPanel', () => ({
  SettingsLanguageServersPanel: () => <div>lsp-panel</div>,
}));
jest.mock('../LocalModelsPanel', () => ({ LocalModelsPanel: () => <div>localmodels-panel</div> }));

// info 渲染工具设置面板
function renderPanel() {
  return render(
    <I18nProvider>
      <ToolsSettingsPanel shell={null} />
    </I18nProvider>,
  );
}

describe('ToolsSettingsPanel 默认 tab 与按需挂载', () => {
  it('默认选中内置工具且只挂载该面板', async () => {
    renderPanel();
    const builtinTab = screen.getByRole('tab', { name: /内置工具/ });
    expect(builtinTab).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findByText('builtin-panel')).toBeInTheDocument();
    // info 未访问的编码 CLI 不应挂载（避免打开设置即加载重面板）
    expect(screen.queryByText('codecli-panel')).not.toBeInTheDocument();
    expect(screen.queryByText('localmodels-panel')).not.toBeInTheDocument();
  });

  it('首次点击编码 CLI 后才挂载，切回仍保留挂载', async () => {
    renderPanel();
    fireEvent.click(screen.getByRole('tab', { name: /编码 CLI/ }));
    expect(await screen.findByText('codecli-panel')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: /内置工具/ }));
    // info 已访问过的面板保持挂载（隐藏但不卸载）
    expect(screen.getByText('codecli-panel')).toBeInTheDocument();
  });

  it('tab 顺序内置工具在首位', () => {
    renderPanel();
    const tabs = screen.getAllByRole('tab').map((tab) => tab.textContent);
    expect(tabs[0]).toContain('内置工具');
  });
});
