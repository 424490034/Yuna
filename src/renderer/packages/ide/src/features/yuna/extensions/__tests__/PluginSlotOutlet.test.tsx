/**
 * PluginSlotOutlet 用例：无贡献不渲染、贡献渲染、单插件抛错隔离。
 */
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { createElement } from 'react';

import { PluginSlotOutlet } from '../PluginSlotOutlet';
import { createPluginSlotRegistry, pluginSlotRegistry, type PluginSlotContext } from '../pluginSlotsCore';

/** 标准上下文（测试用） */
const context: PluginSlotContext = {
  threadId: 'thread-1',
  workspaceRoot: '/ws',
  activeWorkflowId: null,
  t: (key) => key,
};

afterEach(() => {
  // info 清理本次用例写入进程级注册表的贡献
  pluginSlotRegistry.dispose('user:ok');
  pluginSlotRegistry.dispose('user:boom');
});

describe('PluginSlotOutlet', () => {
  it('无贡献时不渲染任何节点', () => {
    const { container } = render(
      createElement(PluginSlotOutlet, { slotId: 'chat.composer.above', context }),
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('渲染已注册贡献并注入上下文', () => {
    pluginSlotRegistry.register({
      slotId: 'chat.composer.above',
      pluginId: 'user:ok',
      renderer: (ctx) => createElement('span', null, `slot:${ctx.threadId}`),
    });
    render(createElement(PluginSlotOutlet, { slotId: 'chat.composer.above', context }));
    expect(screen.getByText('slot:thread-1')).toBeInTheDocument();
  });

  it('单插件渲染抛错时只跳过自身', () => {
    pluginSlotRegistry.register({
      slotId: 'chat.composer.above',
      pluginId: 'user:boom',
      priority: 1,
      renderer: () => {
        throw new Error('render failed');
      },
    });
    pluginSlotRegistry.register({
      slotId: 'chat.composer.above',
      pluginId: 'user:ok',
      priority: 2,
      renderer: () => createElement('span', null, 'healthy'),
    });
    // info React 会把错误边界捕获的异常打印到 console.error，测试期间静音
    const spy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    render(createElement(PluginSlotOutlet, { slotId: 'chat.composer.above', context }));
    expect(screen.getByText('healthy')).toBeInTheDocument();
    spy.mockRestore();
  });

  it('构造独立注册表不污染进程级单例（排序语义）', () => {
    const registry = createPluginSlotRegistry();
    registry.register({ slotId: 's', pluginId: 'b', priority: 20, renderer: () => null });
    registry.register({ slotId: 's', pluginId: 'a', priority: 10, renderer: () => null });
    expect(registry.list('s').map((item) => item.pluginId)).toEqual(['a', 'b']);
    expect(pluginSlotRegistry.list('s')).toHaveLength(0);
  });
});
