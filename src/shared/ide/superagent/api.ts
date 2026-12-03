// info Super-agent API 路由契约：27 个路由，前后端共同依赖，冻结后变更须走契约流程

import type {
  DecisionKind,
  DecisionListDto,
  EngineEventsDto,
  ModelCatalogDto,
  OverviewDto,
  PromptsDto,
  PromptConfigDto,
  SettingsDto,
  SessionsDto,
  SourceDto,
  StateDto,
  ThreadDetailDto,
  ThreadListDto,
  TicketDetailDto,
  TicketListDto,
} from './dto';
import type { PagedQuery, ThreadFilter, TicketFilter } from './constants';

/**
 * 路由契约表：键为「方法 + 路径」，值声明 query / body / response 类型。
 * 前端据此构造请求，后端据此实现 handler，两侧由 typecheck 保证一致。
 */
export interface SuperAgentApi {
  // ===== 读取 =====
  /** 全局状态摘要 */
  'GET state': { response: StateDto };
  /** 概览页 */
  'GET overview': { response: OverviewDto };
  /** 来源列表 */
  'GET sources': { response: SourceDto[] };
  /** Thread 列表 */
  'GET threads': {
    query?: PagedQuery & { filter?: ThreadFilter };
    response: ThreadListDto;
  };
  /** Thread 详情 */
  'GET threads/:key': {
    query?: { limit?: number; before?: string };
    response: ThreadDetailDto;
  };
  /** 决定列表 */
  'GET decisions': {
    query?: PagedQuery & { kind?: DecisionKind; window?: '24h' };
    response: DecisionListDto;
  };
  /** 工单列表 */
  'GET tickets': {
    query?: PagedQuery & { stage?: TicketFilter };
    response: TicketListDto;
  };
  /** 工单详情 */
  'GET tickets/:id': { response: TicketDetailDto };
  /** 按执行器会话反查所属工单（未绑定返回 ticketId 为空） */
  'GET tickets/by-session/:sessionId': { response: { ticketId?: string } };
  /** 设置 */
  'GET settings': { response: SettingsDto };
  /** 模型目录 */
  'GET models': { response: ModelCatalogDto };
  /** 引擎事件流（seq 游标增量；对话视图驱动源） */
  'GET events': {
    query?: { after?: number; limit?: number };
    response: EngineEventsDto;
  };
  /** 会话绑定（调度助理/worker 逻辑键 → 真实会话线程） */
  'GET sessions': { response: SessionsDto };
  /** 提示词 */
  'GET prompts': { query?: { revision?: number }; response: PromptsDto };

  // ===== 工单动作 =====
  /** 重试工单 */
  'POST tickets/:id/retry': { response: { retried: true } };
  /** 停止工单（撤回授权） */
  'POST tickets/:id/stop': { body?: { reason?: string }; response: { stopped: true } };
  /** 回答工单澄清问题（经摄入路径投回提问 Thread，由订阅扇出唤醒 worker） */
  'POST tickets/:id/answer': {
    body: { text: string };
    response: { answered: true; triggerId: string };
  };
  /** 暂停 / 恢复处理 */
  'POST executor/pause': { body: { paused: boolean }; response: { paused: boolean } };

  // ===== Trigger / Thread 动作 =====
  /** 人工从面板发起一条任务请求（建 Thread 并入评估） */
  'POST triggers/human': {
    body: { text: string; threadId?: string };
    response: { stored: boolean; threadKey: string; triggerId: string; fanout: string[] };
  };
  /** 重新评估触发 */
  'POST triggers/:id/requeue': { response: { queued: boolean } };
  /** 取消整条 Thread 的订阅 */
  'POST threads/:key/unsubscribe': { response: { removed: boolean } };
  /** 忽略不可用的决定 */
  'POST decisions/:id/dismiss': { response: { dismissed: true } };

  // ===== 设置 =====
  /** 保存设置块（乐观锁） */
  'PUT settings/:block': {
    body: { value: unknown; revision: number };
    response: { revision: number };
  };
  /** 保存提示词 */
  'PUT prompts': {
    body: { config: PromptConfigDto; baseRevision: number };
    response: { revision: number };
  };

  // ===== 运维 =====
  /** 重新运行启动检查 */
  'POST setup/check': { response: { restarting: true } };
  /** 同步某来源的策略分片 */
  'POST policy-sync/:id': { response: { policy: unknown } };
  /** 刷新某来源的标签 */
  'POST sources/:id/labels': { response: { added: string[] } };
}

/** 路由键类型 */
export type SuperAgentRouteKey = keyof SuperAgentApi;

/** 取某路由的响应类型 */
export type SuperAgentRouteResponse<K extends SuperAgentRouteKey> =
  SuperAgentApi[K] extends { response: infer R } ? R : never;

/** 取某路由的 query 类型（无则 undefined） */
export type SuperAgentRouteQuery<K extends SuperAgentRouteKey> =
  SuperAgentApi[K] extends { query?: infer Q } ? Q : undefined;

/** 取某路由的 body 类型（无则 undefined） */
export type SuperAgentRouteBody<K extends SuperAgentRouteKey> =
  SuperAgentApi[K] extends { body?: infer B } ? B : undefined;
