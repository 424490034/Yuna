/**
 * RE 总览：把会话与轨迹汇总成给其它界面读取的结构。
 */
import type {
  ReKind,
  ReOverview,
  ReOverviewSession,
  ReSession,
  ReTraceInfo,
} from '../../../shared/localLlm/re';

// 会话最多列出（按更新时间新旧）
export const MAX_OVERVIEW_SESSIONS = 300;

// 会话种类判定
export function kindOf(session: Pick<ReSession, 'clone'>): ReKind {
  if (session.clone) return session.clone.scope === 'full' ? 'clone-full' : 'clone-pieces';
  return 'analyse';
}

// 单个会话的轨迹摘要
export function reSessionTrace(session: ReSession): ReTraceInfo {
  const assistants = session.messages.filter((message) => message.role === 'assistant');
  const models = [
    ...new Set(
      assistants
        .map((message) => message.model)
        .filter((model): model is string => typeof model === 'string' && model !== ''),
    ),
  ];
  return {
    sessionId: session.id,
    responses: assistants.length,
    toolRounds: assistants.filter((message) => (message.toolCalls?.length ?? 0) > 0).length,
    models,
    bytes: JSON.stringify(session.messages).length,
    updatedAt: session.updatedAt,
  };
}

// 汇总总览
export function buildReOverview(sessions: ReSession[], recording: boolean): ReOverview {
  const traces = sessions.map(reSessionTrace);
  const byId = new Map(traces.map((trace) => [trace.sessionId, trace]));
  const items: ReOverviewSession[] = sessions.map((session) => {
    const trace = byId.get(session.id);
    return {
      id: session.id,
      title: session.title,
      kind: kindOf(session),
      target: session.target,
      outcome: session.outcome,
      responses: trace?.responses ?? 0,
      toolRounds: trace?.toolRounds ?? 0,
      models: trace?.models ?? [],
      updatedAt: session.updatedAt,
    };
  });
  items.sort((a, b) => b.updatedAt - a.updatedAt);
  const modelCount = new Map<string, number>();
  for (const item of items) {
    for (const model of item.models) {
      modelCount.set(model, (modelCount.get(model) ?? 0) + 1);
    }
  }
  return {
    object: 'local-llm.re.overview',
    sessions: items.slice(0, MAX_OVERVIEW_SESSIONS),
    counts: {
      total: items.length,
      unrated: items.filter((item) => item.outcome === 'unrated').length,
      solved: items.filter((item) => item.outcome === 'solved').length,
      partial: items.filter((item) => item.outcome === 'partial').length,
      failed: items.filter((item) => item.outcome === 'failed').length,
      clone: items.filter((item) => item.kind !== 'analyse').length,
      toolRounds: items.reduce((sum, item) => sum + item.toolRounds, 0),
    },
    models: [...modelCount.entries()]
      .map(([model, count]) => ({ model, sessions: count }))
      .sort((a, b) => b.sessions - a.sessions)
      .slice(0, 10),
    recording,
  };
}
