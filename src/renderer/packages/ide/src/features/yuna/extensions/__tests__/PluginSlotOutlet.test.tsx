/**
 * PluginSlotOutlet 用例：无贡献不渲染、贡献渲染、单插件抛错隔离。
 */
import { render, screen, act } from '@testing-library/react';
import '@testing-library/jest-dom';
import { createElement } from 'react';

import { PluginSlotOutlet } from '../../../../../../agent-chat/src/extensions/PluginSlotOutlet';
import { createPluginSlotRegistry, pluginSlotRegistry, type PluginSlotContext } from '../../../../../../agent-chat/src/extensions/pluginSlotsCore';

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
  pluginSlotRegistry.dispose('user:late');
  pluginSlotRegistry.dispose('user:section-a');
  pluginSlotRegistry.dispose('user:section-b');
  pluginSlotRegistry.dispose('user:owner');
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

  it('贡献渲染在令牌作用域容器内（ref-plugin-slot-scope）', () => {
    pluginSlotRegistry.register({
      slotId: 'chat.composer.above',
      pluginId: 'user:ok',
      renderer: () => createElement('span', null, 'scoped'),
    });
    const { container } = render(
      createElement(PluginSlotOutlet, { slotId: 'chat.composer.above', context }),
    );
    expect(container.querySelector('.ref-plugin-slot-scope')).toBeInTheDocument();
    expect(screen.getByText('scoped')).toBeInTheDocument();
  });

  it('激活后注册的贡献被响应式渲染（无需重新挂载出口）', async () => {
    const { container } = render(
      createElement(PluginSlotOutlet, { slotId: 'chat.header.right', context }),
    );
    expect(container).toBeEmptyDOMElement();
    // info 模拟插件 bundle 异步激活完成（注册须在 act 内触发响应式刷新）
    act(() => {
      pluginSlotRegistry.register({
        slotId: 'chat.header.right',
        pluginId: 'user:late',
        renderer: () => createElement('span', null, 'late arrival'),
      });
    });
    expect(screen.getByText('late arrival')).toBeInTheDocument();
    act(() => {
      pluginSlotRegistry.dispose('user:late');
    });
  });

  it('elect 条目在通用出口按 owner=undefined 选举：弃权跳过、当选渲染', () => {
    // info 弃权（owner undefined 时返回 null，如 quota-notice 按错误码认领）
    pluginSlotRegistry.register({
      slotId: 'chat.composer.above',
      pluginId: 'user:ok',
      elect: (owner) => (owner ? { claim: true } : null),
      renderer: () => createElement('span', null, 'should-not-render'),
    });
    const first = render(createElement(PluginSlotOutlet, { slotId: 'chat.composer.above', context }));
    expect(first.container).toBeEmptyDOMElement();
    first.unmount();
    // info 当选：elect 透传非空即渲染
    pluginSlotRegistry.dispose('user:ok');
    pluginSlotRegistry.register({
      slotId: 'chat.composer.above',
      pluginId: 'user:ok',
      elect: () => ({ claim: true }),
      renderer: () => createElement('span', null, 'claimed'),
    });
    const second = render(createElement(PluginSlotOutlet, { slotId: 'chat.composer.above', context }));
    expect(second.container.textContent).toContain('claimed');
  });

  it('list 槽位按插件过滤：后注册插件不遮蔽先注册插件的设置分区', () => {
    pluginSlotRegistry.register({
      slotId: 'settings.plugins.detail',
      pluginId: 'user:section-a',
      entryId: 'theme-zhongguo',
      renderer: () => createElement('span', null, 'theme section'),
    });
    pluginSlotRegistry.register({
      slotId: 'settings.plugins.detail',
      pluginId: 'user:section-b',
      entryId: 'pet-config',
      renderer: () => createElement('span', null, 'pet section'),
    });
    const viewA = render(
      createElement(PluginSlotOutlet, {
        slotId: 'settings.plugins.detail',
        context,
        pluginId: 'user:section-a',
      }),
    );
    expect(viewA.container.textContent).toContain('theme section');
    expect(viewA.container.textContent).not.toContain('pet section');
    viewA.unmount();
    const viewB = render(
      createElement(PluginSlotOutlet, {
        slotId: 'settings.plugins.detail',
        context,
        pluginId: 'user:section-b',
      }),
    );
    expect(viewB.container.textContent).toContain('pet section');
    expect(viewB.container.textContent).not.toContain('theme section');
    viewB.unmount();
  });

  it('owner 对象扁平展开为条目 props，同时保留 slotOwner 兼容别名', () => {
    const subject = { kind: 'bundle' as const, pkg: { name: 'demo', installed: true, availability: 'profile' as const, official: false, enabled: true, rows: [] } };
    pluginSlotRegistry.register({
      slotId: 'plugins.detail.section',
      pluginId: 'user:owner',
      renderer: (ctx) => {
        const subjectFromProps = (ctx as { subject?: { kind?: string; pkg?: { name?: string } } }).subject;
        const slotOwner = (ctx as { slotOwner?: { subject?: { kind?: string } } }).slotOwner;
        return createElement(
          'span',
          null,
          `subject:${subjectFromProps?.kind}:${subjectFromProps?.pkg?.name}|owner:${slotOwner?.subject?.kind ?? ''}`,
        );
      },
    });
    const { container } = render(
      createElement(PluginSlotOutlet, {
        slotId: 'plugins.detail.section',
        context,
        owner: { subject },
      }),
    );
    expect(container.textContent).toContain('subject:bundle:demo|owner:bundle');
  });

  it('chain 选举：仅 null 视为弃权，undefined 计数命中并透传 matched', () => {
    // info 第一项返回 undefined：官方语义为命中（仅 null 弃权），应渲染并收到 matched=undefined 键
    pluginSlotRegistry.register({
      slotId: 'chat.composer.above',
      pluginId: 'user:ok',
      kind: 'chain',
      elect: () => undefined,
      renderer: (ctx) => createElement(
        'span',
        null,
        `hit:${String(ctx.slotOwner)}:${String((ctx as unknown as Record<string, unknown>).matched)}:${String('matched' in ctx)}`,
      ),
    });
    pluginSlotRegistry.register({
      slotId: 'chat.composer.above',
      pluginId: 'user:boom',
      kind: 'chain',
      elect: () => ({ won: true }),
      renderer: () => createElement('span', null, 'second'),
    });
    const firstView = render(createElement(PluginSlotOutlet, { slotId: 'chat.composer.above', context }));
    expect(screen.getByText('hit:undefined:undefined:true')).toBeInTheDocument();
    firstView.unmount();
    pluginSlotRegistry.dispose('user:ok');
    pluginSlotRegistry.dispose('user:boom');
    // info 第一项返回 null：弃权，由第二项当选并收到 matched
    pluginSlotRegistry.register({
      slotId: 'chat.composer.above',
      pluginId: 'user:ok',
      kind: 'chain',
      elect: () => null,
      renderer: () => createElement('span', null, 'declined'),
    });
    pluginSlotRegistry.register({
      slotId: 'chat.composer.above',
      pluginId: 'user:boom',
      kind: 'chain',
      elect: () => ({ won: true }),
      renderer: (ctx) => createElement('span', null, `elected:${String((ctx as unknown as Record<string, unknown>).matched)}`),
    });
    const view = render(createElement(PluginSlotOutlet, { slotId: 'chat.composer.above', context }));
    expect(view.queryByText('declined')).not.toBeInTheDocument();
    expect(screen.getByText('elected:[object Object]')).toBeInTheDocument();
  });

  it('chain overlay：fallback 锚点常驻并按当选态隐藏，fallbackOnly 只渲染兜底', () => {
    const fallback = createElement('span', null, 'fallback-node');
    // info 无人当选：overlay 锚点 data-hidden=false 且展示 fallback
    const empty = render(createElement(PluginSlotOutlet, {
      slotId: 'shell.overlay',
      context,
      chainOptions: { fallback, overlay: true },
    }));
    const anchor = empty.container.querySelector('.ref-plugin-slot-chain-fallback');
    expect(anchor).toBeInTheDocument();
    expect(anchor?.getAttribute('data-hidden')).toBe('false');
    expect(screen.getByText('fallback-node')).toBeInTheDocument();
    empty.unmount();
    // info 当选：锚点 data-hidden=true 且节点仍在 DOM 中
    pluginSlotRegistry.register({
      slotId: 'shell.overlay',
      pluginId: 'user:ok',
      kind: 'chain',
      elect: () => ({ claim: true }),
      renderer: () => createElement('span', null, 'winner'),
    });
    const overlay = render(createElement(PluginSlotOutlet, {
      slotId: 'shell.overlay',
      context,
      chainOptions: { fallback, overlay: true },
    }));
    expect(overlay.container.querySelector('.ref-plugin-slot-chain-fallback')?.getAttribute('data-hidden')).toBe('true');
    expect(screen.getByText('fallback-node')).toBeInTheDocument();
    expect(screen.getByText('winner')).toBeInTheDocument();
    overlay.unmount();
    // info fallbackOnly：跳过选举，仅渲染 fallback
    const onlyFallback = render(createElement(PluginSlotOutlet, {
      slotId: 'shell.overlay',
      context,
      chainOptions: { fallback, fallbackOnly: true },
    }));
    expect(screen.queryByText('winner')).not.toBeInTheDocument();
    expect(screen.getByText('fallback-node')).toBeInTheDocument();
    onlyFallback.unmount();
  });
});
