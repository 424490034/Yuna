/** Forge 剩余槽位的 IDE 宿主出口回归。 */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { ForgeDiffExtensionPanel, ForgeReviewExtensionCard } from '../../../../../../../agent-chat/src/components/sidebar/forge/ForgeCompatibilitySlots';
import { pluginSlotRegistry } from '../../../../../../../agent-chat/src/extensions/pluginSlotsCore';
import {
  dshForgeChangesAddress,
  getDshForgeChangesCompatibilityService,
  parseDshForgeChangesAddress,
} from '../../../../../../../agent-chat/src/extensions/dshRuntime/dshForgeCompatibility';
import { publishDshWorkspaceNavigationSnapshot } from '../../../../../../../agent-chat/src/extensions/dshRuntime/dshWorkspaceNavigationBridge';

const t = ((key: string) => key) as never;

afterEach(() => {
  pluginSlotRegistry.dispose('test:forge');
  publishDshWorkspaceNavigationSnapshot({});
});

describe('Forge 剩余槽位兼容出口', () => {
  it('changes address 可逆，并为变更请求卡片和评审会话提供宿主 props', () => {
    const localTarget = { sessionId: 'thread-1', source: { kind: 'local' as const } };
    expect(parseDshForgeChangesAddress(dshForgeChangesAddress(localTarget))).toEqual(localTarget);
    expect(getDshForgeChangesCompatibilityService().kinds.changes).toBe('forge-changes');
    publishDshWorkspaceNavigationSnapshot({ sessionId: 'thread-1' });
    const changeTarget = { sessionId: 'thread-1', source: { kind: 'change' as const, url: 'https://git.example/acme/app/pull/7' } };
    getDshForgeChangesCompatibilityService().open(changeTarget);
    let cardUrl = '';
    pluginSlotRegistry.register({
      slotId: 'forge.change-request.card.actions',
      pluginId: 'test:forge',
      renderer: (ctx) => {
        cardUrl = String((ctx as unknown as { url?: unknown }).url ?? '');
        return <button type="button">PR Action</button>;
      },
    });
    pluginSlotRegistry.register({
      slotId: 'forge.review.conversation',
      pluginId: 'test:forge',
      meta: { title: '本地变更评审' },
      renderer: (ctx) => {
        const owner = ctx as unknown as { headline?: string; onWorkspaceSelected?: unknown };
        return <div data-testid="review-conversation">{owner.headline}:{typeof owner.onWorkspaceSelected}</div>;
      },
    });
    render(<ForgeReviewExtensionCard t={t} sessionId="thread-1" workspaceRoot="D:/repo" />);
    expect(screen.getByText('PR Action')).toBeInTheDocument();
    expect(cardUrl).toBe(changeTarget.source.url);
    expect(screen.getByTestId('review-conversation')).toHaveTextContent('本地变更评审:function');
  });

  it('消费 annotation source 与 comment actions，并保存简易评论', async () => {
    const sourceId = 'test.forge.annotations';
    const disposeSource = getDshForgeChangesCompatibilityService().registerAnnotations({
      id: sourceId,
      observe: () => {
        const snapshot = new Map([['src/a.ts', [{
          key: 'note-1',
          place: 'file' as const,
          version: 1,
        }]]]);
        return {
          getSnapshot: () => snapshot,
          subscribe: () => () => undefined,
        };
      },
    });
    pluginSlotRegistry.register({
      slotId: 'forge.diff.line.annotation',
      pluginId: 'test:forge',
      kind: 'keyed',
      cellKey: sourceId,
      renderer: (ctx) => (
        <div data-testid="forge-annotation">{String((ctx as unknown as { annotation?: { key?: string } }).annotation?.key)}</div>
      ),
    });
    pluginSlotRegistry.register({
      slotId: 'forge.diff.comment.actions',
      pluginId: 'test:forge',
      renderer: (ctx) => {
        const owner = ctx as unknown as {
          selection?: { path?: string };
          empty?: boolean;
          send?: (deliver: (body: string) => Promise<string | undefined>) => void;
        };
        return (
          <button
            type="button"
            disabled={owner.empty}
            onClick={() => owner.send?.(async (body) => {
              if (!body) return 'empty';
              return undefined;
            })}
          >
            插件发送
          </button>
        );
      },
    });
    try {
      render(
        <ForgeDiffExtensionPanel
          t={t}
          sessionId="thread-comment"
          path="src/a.ts"
          startLine={3}
          endLine={3}
          digest="digest-1"
        />,
      );
      expect(screen.getByTestId('forge-annotation')).toHaveTextContent('note-1');
      const textarea = screen.getByLabelText('评审意见');
      expect(screen.getByRole('button', { name: '插件发送' })).toBeDisabled();
      fireEvent.change(textarea, { target: { value: '请补测试' } });
      fireEvent.click(screen.getByRole('button', { name: '插件发送' }));
      await waitFor(() => expect(screen.getByText('请补测试')).toBeInTheDocument());
    } finally {
      act(() => disposeSource());
    }
  });
});