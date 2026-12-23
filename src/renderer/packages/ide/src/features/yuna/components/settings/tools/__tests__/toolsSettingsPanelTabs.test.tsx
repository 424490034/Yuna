/**
 * ToolsSettingsPanel 默认 tab 与按需挂载测试
 * 覆盖：默认落在内置工具 / 未访问的编码 CLI 不挂载 / 切换后才挂载 / 切走后保留挂载但隐藏
 */
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import React from 'react';
import { MessageChannel as NodeMessageChannel } from 'worker_threads';
import { I18nProvider } from '../../../../../../../../agent-chat/src/i18n';
import { ToolsSettingsPanel } from '../../../../../../../../agent-chat/src/components/settings/tools/ToolsSettingsPanel';

// info MessageChannel polyfill（jsdom 未提供，antd 组件需要）
if (typeof globalThis.MessageChannel === 'undefined') {
  globalThis.MessageChannel = NodeMessageChannel as unknown as typeof MessageChannel;
}

// info 各 tab 面板替身：以文本标记是否被挂载
jest.mock('../../../../../../../../agent-chat/src/components/settings/tools/BuiltinToolsPanel', () => ({ BuiltinToolsPanel: () => <div>builtin-panel</div> }));
jest.mock('../../../../../../../../agent-chat/src/components/settings/codeCli/SettingsCodeCliPanel', () => ({ SettingsCodeCliPanel: () => <div>codecli-panel</div> }));
jest.mock('../../../../../../../../agent-chat/src/components/settings/SettingsLanguageServersPanel', () => ({
  SettingsLanguageServersPanel: () => <div>lsp-panel</div>,
}));
jest.mock('../../../../../../../../agent-chat/src/components/settings/tools/SettingsDebugAdaptersPanel', () => ({
  SettingsDebugAdaptersPanel: () => <div>debug-panel</div>,
}));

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
    // info 未访问的编码 CLI / 调试适配器不应挂载（避免打开设置即加载重面板）
    expect(screen.queryByText('codecli-panel')).not.toBeInTheDocument();
    expect(screen.queryByText('debug-panel')).not.toBeInTheDocument();
  });

  it('首次点击编码 CLI 后才挂载，切回仍保留挂载但隐藏', async () => {
    renderPanel();
    fireEvent.click(screen.getByRole('tab', { name: /编码 CLI/ }));
    expect(await screen.findByText('codecli-panel')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: /内置工具/ }));
    // info 已访问过的面板保持挂载（隐藏但不卸载）
    expect(screen.getByText('codecli-panel')).toBeInTheDocument();
    // info 切走后不再激活：容器隐藏但面板状态保留
    expect(screen.getByText('codecli-panel')).not.toBeVisible();
  });

  it('tab 顺序内置工具在首位', () => {
    renderPanel();
    const tabs = screen.getAllByRole('tab').map((tab) => tab.textContent);
    expect(tabs[0]).toContain('内置工具');
  });

  it('仅保留四个工具 tab 且按内置工具/编码 CLI/语言服务器/调试适配器排列', () => {
    renderPanel();
    const tabs = screen.getAllByRole('tab').map((tab) => tab.textContent ?? '');
    expect(tabs).toHaveLength(4);
    expect(tabs).toEqual(['内置工具', '编码 CLI', '语言服务器', '调试适配器']);
  });

  it('本地模块与转换内核不再是工具面板 tab（已迁往 LocalModelsPanel）', () => {
    renderPanel();
    // info 本地模型/转换内核相关 tab 已迁入 LocalModelsPanel 内部 tab，不在工具面板出现
    expect(screen.queryByRole('tab', { name: /本地模块/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: /本地模型/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: /转换内核/ })).not.toBeInTheDocument();
  });

  it('首次点击调试适配器后才挂载，切走后保持挂载但隐藏', async () => {
    renderPanel();
    expect(screen.queryByText('debug-panel')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: /调试适配器/ }));
    expect(await screen.findByText('debug-panel')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: /语言服务器/ }));
    // info 切走后仍挂载但隐藏
    expect(screen.getByText('debug-panel')).toBeInTheDocument();
    expect(screen.getByText('debug-panel')).not.toBeVisible();
    // info 语言服务器首次点击后挂载并展示
    expect(await screen.findByText('lsp-panel')).toBeVisible();
  });
});
