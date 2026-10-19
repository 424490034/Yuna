// info internal-URL 补全 RPC：scheme 列表 + 单 scheme 候选（渲染层补全菜单数据源）
import type { LogicFuncProps } from '../../router';
import { IdeUrlRouter } from '../../../aiRuntime/ide/chat/ideUrlRouterCore';
import { getProcessSkills } from '../../../aiRuntime/ide/chat/ideSkillUrlCore';
import { getProcessRules } from '../../../aiRuntime/ide/chat/ideRuleUrlCore';
import {
  ensureRouterRegistered,
  getLastXdevRuntime,
  getThreadXdevRuntime,
  toSessionXdevState,
} from '../../../aiRuntime/ide/chat/ideXdevRuntimeCore';
import type { ResolveContext, UrlCompletion } from '../../../aiRuntime/ide/chat/ideUrlRouterTypes';
import { readChatSnapshotReadonly } from './chatRpc';

// info 请求形状
export interface UrlCompletionRpcReq {
  // info 操作：schemes=列出可补全 scheme / complete=取单 scheme 候选
  op?: 'schemes' | 'complete';
  // info 目标 scheme（complete）
  scheme?: string;
  // info 查询串（complete）
  query?: string;
  // info 调用会话线程 id（按线程重建上下文）
  threadId?: string;
}

// info 响应形状
export interface UrlCompletionRpcResp {
  // info 是否成功
  ok: boolean;
  // info schemes 操作结果
  schemes?: string[];
  // info complete 操作结果
  items?: UrlCompletion[];
  // info 失败原因
  error?: string;
}

// info 入参类型
type Props = LogicFuncProps<UrlCompletionRpcReq, UrlCompletionRpcResp>;

// info 未知值收窄为字符串（非法回退空串）
function asString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

// info 按 threadId 重建读上下文（工作区根取自会话快照；技能/规则取进程级注册）
function buildResolveContext(threadId: string): ResolveContext {
  // info 线程兜底：渲染层未给出（新会话/currentId 空）时取会话快照当前线程
  const snapshot = readChatSnapshotReadonly();
  // info 空串归一：threadId/currentId 缺失时回退空串，后续按真值判空
  const resolvedId = threadId || snapshot.currentId || '';
  const thread = resolvedId ? snapshot.threads.find((candidate) => candidate.id === resolvedId) : undefined;
  // info xd:// 设备状态注入（线程运行时优先；无则进程级最近运行时兜底，保证新会话也有候选）
  const runtime = (resolvedId ? getThreadXdevRuntime(resolvedId) : undefined) ?? getLastXdevRuntime();
  return {
    cwd: thread?.workspaceRoot ?? undefined,
    sessionId: resolvedId || undefined,
    // info local:// 会话根映射（补全需 sessionId，否则 local 候选恒空）
    localProtocolOptions: resolvedId ? { sessionId: resolvedId } : undefined,
    session: resolvedId
      ? { threadId: resolvedId, ...(runtime ? { xdevState: toSessionXdevState(runtime, resolvedId) } : {}) }
      : undefined,
    skills: getProcessSkills(),
    rules: getProcessRules(),
  };
}

// info /ide/url-completion/rpc 入口：internal-URL scheme/候选补全
export default async function (props: Props): Promise<UrlCompletionRpcResp> {
  const body = (props?.requestBody?.body ?? {}) as Record<string, unknown>;
  const op = asString(body.op);
  // info 保证路由已注册（首个对话轮前方案列表非空；幂等）
  ensureRouterRegistered();
  const router = IdeUrlRouter.instance();
  if (op === 'schemes') {
    return { ok: true, schemes: router.completionSchemes() };
  }
  if (op === 'complete') {
    const scheme = asString(body.scheme);
    if (!scheme) {
      return { ok: false, error: 'invalid-scheme' };
    }
    const query = asString(body.query);
    const context = buildResolveContext(asString(body.threadId));
    const items = await router.complete(scheme, query, context);
    return { ok: true, items: items ?? [] };
  }
  return { ok: false, error: 'invalid-op' };
}
