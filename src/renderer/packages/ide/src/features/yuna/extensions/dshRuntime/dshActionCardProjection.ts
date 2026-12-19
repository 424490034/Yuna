/** DSH action-card 会话投影：从事件流恢复 proposals 和 decisions。 */

import type { DshSessionEvent } from '../../../../../../../../shared/ide/dshSessionEventTypes';
import { firstDshActionCardProposal, type DshActionCardProposalFields } from '../../../../../../../../shared/ide/dshActionCardFence';

export interface DshActionCardProposal extends DshActionCardProposalFields {
  readonly cardId: string;
  readonly turn: number;
}

export interface DshActionCardDecision {
  readonly cardId: string;
  readonly action: string;
  readonly phase: string;
  readonly data?: Record<string, unknown>;
}

export interface DshActionCardView {
  readonly proposals: Readonly<Record<string, DshActionCardProposal>>;
  readonly decisions: Readonly<Record<string, DshActionCardDecision>>;
}

function decisionOf(value: unknown): DshActionCardDecision | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  if (Object.keys(record).some(key => key !== 'cardId' && key !== 'action' && key !== 'phase' && key !== 'data')) {
    return undefined;
  }
  const cardId = typeof record.cardId === 'string' && record.cardId.length > 0 ? record.cardId : undefined;
  const action = typeof record.action === 'string' && record.action.length > 0 ? record.action : undefined;
  const phase = typeof record.phase === 'string' && record.phase.length > 0 ? record.phase : undefined;
  const data = record.data;
  if (!cardId || !action || !phase) return undefined;
  if (data !== undefined && (!data || typeof data !== 'object' || Array.isArray(data))) return undefined;
  return {
    cardId,
    action,
    phase,
    ...(data === undefined ? {} : { data: data as Record<string, unknown> }),
  };
}

/** 按事件序号折叠出当前卡片视图；ID 使用助手消息 id，与官方 projection 一致。 */
export function foldDshActionCards(events: readonly DshSessionEvent[]): DshActionCardView {
  const proposals: Record<string, DshActionCardProposal> = {};
  const decisions: Record<string, DshActionCardDecision> = {};
  let admittedTurn: number | null = null;
  for (const event of events) {
    if (event.type === 'assistant/message') {
      if (!event.data || typeof event.data !== 'object' || Array.isArray(event.data)) continue;
      const data = event.data as Record<string, unknown>;
      const turn = typeof data.turn === 'number' && Number.isSafeInteger(data.turn) && data.turn >= 0
        ? data.turn : undefined;
      if (turn === undefined || data.interrupted === true || admittedTurn === turn) continue;
      const message = data.message;
      if (!message || typeof message !== 'object' || Array.isArray(message)) continue;
      const messageRecord = message as Record<string, unknown>;
      const cardId = typeof messageRecord.id === 'string' && messageRecord.id.length > 0
        ? messageRecord.id : undefined;
      const content = messageRecord.content;
      if (!cardId || !Array.isArray(content)) continue;
      let fields: DshActionCardProposalFields | undefined;
      for (const block of content) {
        if (!block || typeof block !== 'object' || Array.isArray(block)) continue;
        const candidate = block as Record<string, unknown>;
        if (candidate.type !== 'text' || typeof candidate.text !== 'string') continue;
        fields = firstDshActionCardProposal(candidate.text);
        if (fields !== undefined) break;
      }
      if (!fields) continue;
      proposals[cardId] = { cardId, turn, ...fields };
      admittedTurn = turn;
      continue;
    }
    if (event.type === 'action-cards/decision'
      || (event.ignorable === true && event.type === 'plugin:action-cards/decision')) {
      const decision = decisionOf(event.data);
      if (decision) decisions[decision.cardId] = decision;
    }
  }
  return { proposals, decisions };
}
