/** ChatMarkdown 官方 Markdown fence HOC 消费回归。 */
import type { ComponentProps, ReactNode } from 'react';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { ChatMarkdown } from '../../../../../../../agent-chat/src/components/panel/ChatMarkdown';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n';
import { pluginSlotRegistry } from '../../../../../../../agent-chat/src/extensions/pluginSlotsCore';

jest.mock('../../../../../../../agent-chat/src/components/panel/devEnv', () => ({ isDevEnv: false }));
jest.mock('../../../../../../../agent-chat/src/utils/debugLog', () => ({ debugLog: () => undefined }));
jest.mock('react-markdown', () => ({
  __esModule: true,
  default: ({ children, components }: { children?: unknown; components?: Record<string, unknown> }) => {
    const { createElement, Fragment } = jest.requireActual<typeof import('react')>('react');
    const text = String(children ?? '');
    const match = /```([\w-]+)\n([\s\S]*?)\n```/.exec(text);
    if (!match) return createElement('div', null, text);
    const Pre = components?.pre as ((props: Record<string, unknown>) => unknown) | undefined;
    if (!Pre) return createElement('pre', null, match[2]);
    return createElement(
      Fragment,
      null,
      createElement(Pre as never, {}, createElement('code', { className: `language-${match[1]}` }, match[2])),
    );
  },
}));
jest.mock('remark-gfm', () => ({ __esModule: true, default: () => undefined }));
jest.mock('../../../../../../../agent-chat/src/components/panel/AgentActivityGroup', () => ({ AgentActivityGroup: () => null }));
jest.mock('../../../../../../../agent-chat/src/components/panel/AgentCommandCard', () => ({ AgentCommandCard: () => null }));
jest.mock('../../../../../../../agent-chat/src/components/panel/XdevToolCallCard', () => ({ XdevToolCallCard: () => null }));
jest.mock('../../../../../../../agent-chat/src/components/panel/AgentDiffCard', () => ({ AgentDiffCard: () => null }));
jest.mock('../../../../../../../agent-chat/src/components/panel/AgentStreamingFenceCard', () => ({ AgentStreamingFenceCard: () => null }));
jest.mock('../../../../../../../agent-chat/src/components/panel/AgentEditCard', () => ({ AgentEditCard: () => null }));
jest.mock('../../../../../../../agent-chat/src/components/panel/AgentResultCard', () => ({ AgentResultCard: () => null }));
jest.mock('../../../../../../../agent-chat/src/components/panel/AgentToolCard', () => ({ AgentToolCard: () => null }));
jest.mock('../../../../../../../agent-chat/src/components/panel/debugCard/AgentDebugCard', () => ({ AgentDebugCard: () => null }));

function renderMarkdown(props: Partial<ComponentProps<typeof ChatMarkdown>>) {
  return render(
    <I18nProvider>
      <ChatMarkdown content="" {...props} />
    </I18nProvider>,
  );
}

afterEach(() => pluginSlotRegistry.dispose('test:fence'));

describe('ChatMarkdown conversation.chat.markdown.fence', () => {
  it('按语言 key 选择 HOC，传入 lang/code/streaming 并保留 fallback children', () => {
    function FenceHoc(props: {
      children?: ReactNode;
      'data-lang'?: string;
      'data-code'?: string;
      'data-streaming'?: string;
    }) {
      return (
        <section
          data-testid="fence-hoc"
          data-lang={props['data-lang']}
          data-code={props['data-code']}
          data-streaming={props['data-streaming']}
        >
          {props.children}
        </section>
      );
    }
    pluginSlotRegistry.register({
      slotId: 'conversation.chat.markdown.fence',
      pluginId: 'test:fence',
      kind: 'hoc',
      hocKey: 'action-card',
      renderer: (ctx) => {
        const props = ctx as unknown as Record<string, unknown>;
        return (
          <FenceHoc
            data-lang={String(props.lang ?? '')}
            data-code={String(props.code ?? '')}
            data-streaming={String(props.streaming === true)}
          />
        );
      },
    });
    pluginSlotRegistry.register({
      slotId: 'conversation.chat.markdown.fence',
      pluginId: 'test:fence',
      kind: 'hoc',
      hocKey: 'math',
      renderer: () => <div data-testid="wrong-language-hoc" />,
    });

    renderMarkdown({
      threadId: 'thread-1',
      content: '```action-card\n{"action":"enable"}\n```',
      showAgentWorking: true,
    });
    const hoc = screen.getByTestId('fence-hoc');
    expect(hoc).toHaveAttribute('data-lang', 'action-card');
    expect(hoc).toHaveAttribute('data-code', '{"action":"enable"}');
    expect(hoc).toHaveAttribute('data-streaming', 'true');
    expect(screen.queryByTestId('wrong-language-hoc')).toBeNull();
    expect(hoc.textContent ?? '').toContain('action-card');
    expect(hoc.textContent ?? '').toContain('enable');
  });
});