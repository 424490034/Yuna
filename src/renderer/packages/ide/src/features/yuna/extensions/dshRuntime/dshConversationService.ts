/** 官方 conversation 服务：scope 会话动作与 composer block 登记。 */

import { createSnapshotStore, type SnapshotStore } from '../../../../../../agent-chat/src/extensions/dshRuntime/dshClientStoreBridge';
import { composerSegmentsActions } from '../../../../../../agent-chat/src/utils/composerStore';
import { dshRetainedSessionService } from '../../../../../../agent-chat/src/extensions/dshRuntime/sessions/dshRetainedSessionService';

const blocks = new Map<string, SnapshotStore<{ readonly reason: string } | undefined>>();

function blockStore(sessionId: string): SnapshotStore<{ readonly reason: string } | undefined> {
  let store = blocks.get(sessionId);
  if (!store) {
    store = createSnapshotStore<{ readonly reason: string } | undefined>(undefined, { flush: 'sync' });
    blocks.set(sessionId, store);
  }
  return store;
}

function sessionIdOf(scope: unknown): string {
  const fromScope = scope && typeof scope === 'object'
    ? dshRetainedSessionService.scopeOf(scope as Record<string, unknown>)
    : undefined;
  const fromService = dshRetainedSessionService.list.getSnapshot().current?.id;
  const fromWorkspace = dshRetainedSessionService.list.getSnapshot().ids[0];
  const sessionId = fromScope ?? fromService ?? fromWorkspace;
  if (!sessionId) throw new Error('conversation: no Session is in scope');
  return sessionId;
}

function sessionFace(scope: unknown) {
  const sessionId = sessionIdOf(scope);
  const binding = dshRetainedSessionService.binding(sessionId);
  if (!binding) throw new Error(`conversation: Session "${sessionId}" is not retained`);
  return binding.session;
}

function inputFacade(scope: unknown): Record<string, unknown> {
  const sessionId = sessionIdOf(scope);
  const state = createSnapshotStore({
    draft: '',
    phase: 'idle',
    attachments: [] as readonly string[],
    decorations: [] as readonly unknown[],
  }, { flush: 'sync' });
  const setDraft = (text: string): void => {
    const normalized = typeof text === 'string' ? text : String(text ?? '');
    composerSegmentsActions.setMain(normalized
      ? [{ id: `dsh-draft-${Date.now()}`, kind: 'text', text: normalized }]
      : []);
    state.update((draft) => { draft.draft = normalized; });
  };
  return {
    setDraft,
    beginCommand: () => false,
    insertReference: () => false,
    insertQuote: (text: string) => {
      setDraft(`> ${String(text).replace(/\n/g, '\n> ')}`);
      return true;
    },
    addAttachments: () => false,
    addReferences: () => false,
    canInsertReferences: () => true,
    removeAttachment: () => false,
    pruneAttachments: () => undefined,
    submit: () => undefined,
    notify: (level: 'info' | 'error', text: string) => {
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('yuna:dsh-composer-notice', {
          detail: { sessionId, level, text },
        }));
      }
    },
    focus: () => {
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('yuna:dsh-composer-focus', { detail: { sessionId } }));
      }
    },
    state,
  };
}

export const dshConversationService = {
  input: {
    for: (scope: unknown) => inputFacade(scope),
    requestDraftInitialization: (_binding: unknown, options: { readonly prompt?: string }): 'applied' | 'preserved' => {
      if (options.prompt === undefined) return 'preserved';
      composerSegmentsActions.setMain([
        { id: `dsh-draft-${Date.now()}`, kind: 'text', text: options.prompt },
      ]);
      return 'applied';
    },
  },
  blocks: {
    set(sessionId: string, block: { readonly reason: string } | undefined): void {
      blockStore(sessionId).set(block);
    },
    storeFor(sessionId: string): SnapshotStore<{ readonly reason: string } | undefined> {
      return blockStore(sessionId);
    },
    forget(sessionId: string): void {
      blocks.delete(sessionId);
    },
  },
  async send(text: string, scope?: unknown): Promise<void> {
    const session = sessionFace(scope);
    const result = await session.prompt([{ type: 'text', text }], 'queue');
    if (!result.ok) throw new Error(`conversation.send failed: ${result.error.code}: ${result.error.message}`);
  },
  async updateQueue(itemId: string, action: unknown, scope?: unknown): Promise<void> {
    const result = await sessionFace(scope).updateQueue(itemId, action);
    if (!result.ok) throw new Error(`conversation.updateQueue failed: ${result.error.code}: ${result.error.message}`);
  },
  async cancel(scope?: unknown): Promise<void> {
    const result = await sessionFace(scope).cancel();
    if (!result.ok) throw new Error(`conversation.cancel failed: ${result.error.code}: ${result.error.message}`);
  },
  async loadOlder(scope?: unknown): Promise<void> {
    await sessionFace(scope).loadOlder();
  },
};
