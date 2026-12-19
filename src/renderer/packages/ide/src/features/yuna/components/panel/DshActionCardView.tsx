/** DSH action-card 渲染：已注册 body 优先，否则官方语义的 fallback frame。 */

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import type { DshSessionEvent } from '../../../../../../../../shared/ide/dshSessionEventTypes';
import {
  parseDshSessionEventNotification,
  parseDshSessionEventPageResponse,
} from '../../../../../../../../shared/ide/dshSessionEventProtocol';
import { DSH_SESSION_EVENT_PAGE_LIMIT_MAX } from '../../../../../../../../shared/ide/dshSessionEventWindow';
import {
  foldDshActionCards,
  type DshActionCardDecision,
  type DshActionCardView,
} from '../../extensions/dshRuntime/dshActionCardProjection';
import {
  getDshActionCardRegistry,
  getDshActionCardRegistryRevision,
  subscribeDshActionCardRegistry,
  translateDshActionCardBody,
  type DshActionCardFrameProps,
} from '../../extensions/dshRuntime/dshActionCardRegistry';

interface ActionCardResultLike {
  readonly status?: string;
  readonly reason?: string;
}

const EMPTY_VIEW: DshActionCardView = { proposals: {}, decisions: {} };

function normalizedResult(value: unknown): ActionCardResultLike | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const reply = value as { ok?: unknown; value?: unknown };
  if (reply.ok !== true) return undefined;
  return reply.value && typeof reply.value === 'object'
    ? reply.value as ActionCardResultLike
    : undefined;
}

async function readActionCardView(
  shell: NonNullable<Window['yunaShell']>,
  sessionId: string,
): Promise<DshActionCardView> {
  try {
    const projected = await shell.invoke('dsh:readSessionProjections', {
      threadId: sessionId,
      keys: ['actionCards'],
    }) as { ok?: unknown; values?: unknown };
    if (projected?.ok === true && projected.values && typeof projected.values === 'object') {
      const value = (projected.values as Record<string, unknown>).actionCards;
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        const view = value as { proposals?: unknown; decisions?: unknown };
        if (view.proposals && typeof view.proposals === 'object' && !Array.isArray(view.proposals)
          && view.decisions && typeof view.decisions === 'object' && !Array.isArray(view.decisions)) {
          return value as DshActionCardView;
        }
      }
    }
  } catch {
    // 官方 projection 未挂载时回落到同一权威事件日志的本地折叠。
  }
  const pages: DshSessionEvent[][] = [];
  const tail = parseDshSessionEventPageResponse(await shell.invoke('dsh:readSessionEvents', {
    threadId: sessionId,
    limit: DSH_SESSION_EVENT_PAGE_LIMIT_MAX,
  }));
  if (!tail.ok) throw new Error(tail.error);
  const tailEvents = tail.window.entries.map(entry => entry.event);
  if (tailEvents.length > 0) pages.unshift(tailEvents);
  let beforeSeq = tailEvents[0]?.seq;
  let hasMore = tail.window.hasMore;
  for (let guard = 0; hasMore && beforeSeq !== undefined && beforeSeq > 0 && guard < 100000; guard += 1) {
    const fromSeq = Math.max(0, beforeSeq - DSH_SESSION_EVENT_PAGE_LIMIT_MAX);
    const page = parseDshSessionEventPageResponse(await shell.invoke('dsh:readSessionEvents', {
      threadId: sessionId,
      fromSeq,
      limit: beforeSeq - fromSeq,
    }));
    if (!page.ok) throw new Error(page.error);
    const events = page.window.entries.map(entry => entry.event);
    if (events.length === 0) break;
    const lastSeq = events.at(-1)?.seq;
    if (lastSeq === undefined || lastSeq + 1 !== beforeSeq) break;
    pages.unshift(events);
    beforeSeq = events[0]!.seq;
    hasMore = page.window.hasMore;
  }
  return foldDshActionCards(pages.flat().sort((left, right) => left.seq - right.seq));
}

function useDshActionCards(sessionId: string): DshActionCardView {
  const shell = typeof window !== 'undefined' ? window.yunaShell : undefined;
  const [cards, setCards] = useState<DshActionCardView>(EMPTY_VIEW);
  useEffect(() => {
    if (!shell || !sessionId) {
      setCards(EMPTY_VIEW);
      return;
    }
    let alive = true;
    let running = false;
    let dirty = false;
    let loadSequence = 0;
    const load = async (): Promise<void> => {
      if (running) {
        dirty = true;
        return;
      }
      running = true;
      const sequence = ++loadSequence;
      try {
        const next = await readActionCardView(shell, sessionId);
        if (alive && sequence === loadSequence) setCards(next);
      } catch {
        // 损坏或瞬时失败的日志不覆盖上一份有效视图；后续真实事件会重新拉取。
      } finally {
        running = false;
        if (alive && dirty) {
          dirty = false;
          void load();
        }
      }
    };
    void load();
    const unsubscribe = shell.subscribeChat?.((raw) => {
      try {
        const notification = parseDshSessionEventNotification(raw);
        if (notification === null || notification.threadId !== sessionId) return;
        if (notification.type === 'dsh_session_assistant_live_chunk') return;
        void load();
      } catch {
        // DSH 载荷损坏时以持久日志为权威重新建立视图。
        void load();
      }
    });
    return () => {
      alive = false;
      unsubscribe?.();
    };
  }, [shell, sessionId]);
  return cards;
}

const WIDE_GRAPHEME = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\u3000-\u303f\uff00-\uff60\uffe0-\uffe6]/u;
const FOLD_WIDTH = 260;

/** 按官方的宽字符权重折叠 brief；原文始终完整保留在 props 中。 */
function DshFoldedText({
  text,
  expandLabel,
  collapseLabel,
}: {
  readonly text: string;
  readonly expandLabel: string;
  readonly collapseLabel: string;
}): ReactNode {
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  const preview = useMemo(() => {
    const compact = text.replace(/\s+/g, ' ').trim();
    const characters = Array.from(compact);
    let width = 0;
    for (const [index, character] of characters.entries()) {
      width += WIDE_GRAPHEME.test(character) ? 2 : 1;
      if (width > FOLD_WIDTH) return characters.slice(0, index).join('').trimEnd() + '…';
    }
    return undefined;
  }, [text]);
  const toggle = useCallback((): void => setExpanded(value => !value), []);
  return (
    <>
      <p id={id} className="ref-dsh-action-card-brief">{expanded || preview === undefined ? text : preview}</p>
      {preview !== undefined ? (
        <button type="button" className="ref-dsh-action-card-toggle" aria-expanded={expanded} aria-controls={id} onClick={toggle}>
          {expanded ? collapseLabel : expandLabel}
        </button>
      ) : null}
    </>
  );
}

function DshActionCardFallback({
  summary,
  decision,
  act,
  t,
}: {
  readonly summary: ReactNode;
  readonly decision: DshActionCardDecision | undefined;
  readonly act: (verb: string, payload?: Record<string, unknown>) => Promise<ActionCardResultLike | undefined>;
  readonly t: (key: string, params?: Record<string, string | number>) => string;
}): ReactNode {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<'unavailable' | 'transport' | undefined>();
  const dismiss = useCallback(async (): Promise<void> => {
    setPending(true);
    setError(undefined);
    try {
      const result = await act('dismiss');
      if (result === undefined) setError('transport');
      else if (result.status === 'refused' || result.status === 'unconfirmed') setError('unavailable');
    } catch {
      setError('transport');
    } finally {
      setPending(false);
    }
  }, [act]);
  return (
    <div className="ref-dsh-action-card-body">
      {summary}
      {decision?.phase === 'dismissed' ? <p role="status" className="ref-dsh-action-card-status">{t('agent.actionCard.dismissed')}</p> : null}
      {error !== undefined ? (
        <p role="alert" className="ref-dsh-action-card-status">
          {t(error === 'transport' ? 'agent.actionCard.transport' : 'agent.actionCard.unavailable')}
        </p>
      ) : null}
      {decision === undefined ? (
        <footer className="ref-dsh-action-card-footer">
          <button type="button" disabled={pending} onClick={() => void dismiss()}>{t('agent.actionCard.dismiss')}</button>
        </footer>
      ) : null}
    </div>
  );
}

export function DshActionCardTail({
  sessionId,
  messageId,
  t,
}: {
  readonly sessionId: string;
  readonly messageId: string;
  readonly t: (key: string, params?: Record<string, string | number>) => string;
}): ReactNode {
  const view = useDshActionCards(sessionId);
  const proposal = Object.hasOwn(view.proposals, messageId) ? view.proposals[messageId] : undefined;
  const decision = proposal && Object.hasOwn(view.decisions, proposal.cardId)
    ? view.decisions[proposal.cardId]
    : undefined;
  useSyncExternalStore(
    subscribeDshActionCardRegistry,
    getDshActionCardRegistryRevision,
    getDshActionCardRegistryRevision,
  );
  const registry = getDshActionCardRegistry();
  const bodies = useSyncExternalStore(
    registry.source.subscribe,
    registry.source.getSnapshot,
    registry.source.getSnapshot,
  );
  const shell = typeof window !== 'undefined' ? window.yunaShell : undefined;
  const act = useCallback(async (
    verb: string,
    payload?: Record<string, unknown>,
  ): Promise<ActionCardResultLike | undefined> => {
    if (!shell || !proposal) return undefined;
    try {
      const response = await shell.invoke('chat:dshActionCardAct', {
        sessionId,
        cardId: proposal.cardId,
        action: proposal.action,
        verb,
        ...(payload === undefined ? {} : { data: payload }),
      });
      return normalizedResult(response);
    } catch {
      return undefined;
    }
  }, [proposal, sessionId, shell]);
  if (!proposal) return null;
  const body = bodies.get(proposal.action);
  const summary = (
    <>
      <strong className="ref-dsh-action-card-title">{proposal.title}</strong>
      <DshFoldedText
        text={proposal.brief}
        expandLabel={t('agent.actionCard.expandBrief')}
        collapseLabel={t('agent.actionCard.collapseBrief')}
      />
    </>
  );
  const fallback = <DshActionCardFallback summary={summary} decision={decision} act={act} t={t} />;
  const frameProps: DshActionCardFrameProps = {
    proposal,
    decision,
    sessionId,
    summary,
    fallback,
    Folded: DshFoldedText,
    act: act as DshActionCardFrameProps['act'],
  };
  const fallbackTranslate = (key: string, params?: Record<string, string | number>): string =>
    t(key, params);
  const content = body === undefined
    ? fallback
    : body.render(frameProps, translateDshActionCardBody(body, fallbackTranslate));
  return (
    <section
      className="ref-dsh-action-card"
      aria-label={proposal.title}
      data-action-card={proposal.cardId}
      data-action={proposal.action}
    >
      {content}
    </section>
  );
}
