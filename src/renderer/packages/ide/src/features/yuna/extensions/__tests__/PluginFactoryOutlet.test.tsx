/** PluginFactoryOutlet：官方 named factory 的 React 消费面。 */
import { act, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { PluginFactoryOutlet } from '../../../../../../agent-chat/src/extensions/PluginSlotOutlet';
import { pluginSlotRegistry, type PluginSlotContext } from '../../../../../../agent-chat/src/extensions/pluginSlotsCore';

const context: PluginSlotContext = {
  threadId: null,
  workspaceRoot: null,
  activeWorkflowId: null,
  t: (key) => key,
};

afterEach(() => pluginSlotRegistry.dispose('test:factory'));

describe('PluginFactoryOutlet', () => {
  it('按 name 渲染 Factory 并合并 owner props，空定义回落 fallback', () => {
    const { rerender } = render(
      <PluginFactoryOutlet
        name="conversation.images.content"
        context={context}
        fallback={<div data-testid="fallback">fallback</div>}
      />,
    );
    expect(screen.getByTestId('fallback')).toBeInTheDocument();

    act(() => pluginSlotRegistry.registerFactory('conversation.images.content', {
      slotId: 'conversation.images.content',
      pluginId: 'test:factory',
      renderer: (props) => (
        <div data-testid="factory">
          {String((props as unknown as { images?: unknown[] }).images?.length ?? 0)}
        </div>
      ),
    }));
    rerender(
      <PluginFactoryOutlet
        name="conversation.images.content"
        context={context}
        ownerProps={{ images: [{}, {}] }}
        fallback={<div data-testid="fallback">fallback</div>}
      />,
    );
    expect(screen.getByTestId('factory')).toHaveTextContent('2');
    expect(screen.queryByTestId('fallback')).toBeNull();
  });
});