/**
 * petApiStateRpc2 — 对外 API 睡眠/工作状态/余额/环境/会话/重载通道。
 *
 * 需要渲染层执行的动作（睡下/叫醒/余额刷新）经事件桥派发并等待回执；
 * 外部工作状态与天气等纯数据读写直接在主进程落状态并写入叶子化状态缓存。
 */
import type { LogicFuncProps } from '../../../router';
import { asText, checkPetApiLock } from '../../../../petDesktop/petApiGuard';
import { requestPetApiReply } from '../../../../petDesktop/petApiEventBridge';
import { getPetLock } from '../../../../petDesktop/petApiLock';
import { pushPetApiSection } from '../../../../petDesktop/petApiState';
import { getEnvironment, type EnvInfo } from '../../../../petDesktop/petWeather';
import { focusIdeThread, type PetFocusThreadResult } from '../../../../petDesktop/petFocusThread';
import { closeKKDesktopWin, openKKDesktopWin } from '../../../../routerWin/kkDesktop/win';

/** 渲染执行等待上限 */
const RENDER_TIMEOUT_MS = 5_000;

/** 外部工作状态槽（最后写入生效） */
export interface PetApiWorkStatus {
  /** 状态标识（空串=空闲） */
  state: string;
  /** 任务描述 */
  task: string;
  /** 写入时间（毫秒） */
  updatedAt: number;
}

/** 请求体 */
interface PetApiStateBody {
  /** 动作（sleep/wake/work-status/balance/environment/focus-session/reload） */
  action?: string;
  /** 实例 id */
  petId?: string;
  /** 锁 id（sleep 必填） */
  lockId?: string;
  /** 工作状态标识 */
  state?: string;
  /** 工作状态任务描述 */
  task?: string;
  /** 是否强刷环境缓存 */
  fresh?: boolean;
  /** 目标会话线程 id */
  threadId?: string;
}

/** 响应体 */
export interface PetApiState2Response {
  /** 是否成功 */
  ok: boolean;
  /** 失败原因 */
  error?: string;
  /** 锁失效原因 */
  cause?: string;
  /** 天气环境（environment） */
  environment?: EnvInfo;
  /** 会话切换结果（focus-session） */
  focus?: PetFocusThreadResult;
}

type PetApiState2Props = LogicFuncProps<unknown, PetApiStateBody>;

/** 当前外部工作状态（null=空闲） */
let workStatus: PetApiWorkStatus | null = null;

/** 读取外部工作状态（供状态缓存与单测读取） */
export const getPetApiWorkStatus = (): PetApiWorkStatus | null => workStatus;

/** 写入外部工作状态并推入区块叶 */
const setWorkStatus = (next: PetApiWorkStatus | null): void => {
  workStatus = next;
  pushPetApiSection('workStatus', next);
};

/** 睡下：锁占用期间拒绝（联动演出中不允许睡） */
const handleSleep = async (body: PetApiStateBody): Promise<PetApiState2Response> => {
  /** 目标实例 */
  const petId = asText(body.petId) || 'main';
  // info 锁占用期间禁止睡下：占用方正在做联动演出
  if (getPetLock(petId)) {
    return { ok: false, error: 'lock-required' };
  }
  const reply = await requestPetApiReply({ petId, type: 'sleep' }, RENDER_TIMEOUT_MS);
  if (!reply.ok) {
    return { ok: false, error: reply.error ?? 'sleep-failed' };
  }
  return { ok: true };
};

/** 叫醒：幂等（没睡也回成功） */
const handleWake = async (body: PetApiStateBody): Promise<PetApiState2Response> => {
  /** 目标实例 */
  const petId = asText(body.petId) || 'main';
  const reply = await requestPetApiReply({ petId, type: 'wake' }, RENDER_TIMEOUT_MS);
  if (!reply.ok) {
    return { ok: false, error: reply.error ?? 'wake-failed' };
  }
  return { ok: true };
};

/** 余额刷新：按需刷新指定实例（事件派发，不等长耗时结果） */
const handleBalance = async (body: PetApiStateBody): Promise<PetApiState2Response> => {
  /** 目标实例 */
  const petId = asText(body.petId) || 'main';
  const reply = await requestPetApiReply({ petId, type: 'balance' }, RENDER_TIMEOUT_MS);
  if (!reply.ok) {
    return { ok: false, error: reply.error ?? 'balance-failed' };
  }
  return { ok: true };
};

/** 环境天气读取（fresh 强刷） */
const handleEnvironment = async (body: PetApiStateBody): Promise<PetApiState2Response> => {
  const environment = await getEnvironment({ fresh: body.fresh === true });
  pushPetApiSection('env', environment);
  return { ok: true, environment };
};

/** 会话切换（聚焦 ide 并广播目标线程） */
const handleFocusSession = async (body: PetApiStateBody): Promise<PetApiState2Response> => {
  const focus = await focusIdeThread(asText(body.threadId));
  if (!focus.ok) {
    return { ok: false, error: focus.error ?? 'focus-failed', focus };
  }
  pushPetApiSection('focusSession', { threadId: asText(body.threadId) });
  return { ok: true, focus };
};

/** 按最新配置重建桌宠窗 */
const handleReload = async (): Promise<PetApiState2Response> => {
  closeKKDesktopWin();
  openKKDesktopWin();
  return { ok: true };
};

/** /ai/petApi/state2 统一入口（按 action 分派） */
export default async (requestData: PetApiState2Props): Promise<PetApiState2Response> => {
  const body = requestData.requestBody?.body ?? {};
  /** 动作名 */
  const action = asText(body.action);

  if (action === 'sleep') {
    return handleSleep(body);
  }
  if (action === 'wake') {
    return handleWake(body);
  }
  if (action === 'work-status') {
    /** 工作状态标识与任务描述 */
    const state = asText(body.state);
    const task = asText(body.task);
    // info 空状态视为清空（DELETE 语义）
    setWorkStatus(state ? { state, task, updatedAt: Date.now() } : null);
    return { ok: true };
  }
  if (action === 'balance') {
    return handleBalance(body);
  }
  if (action === 'environment') {
    return handleEnvironment(body);
  }
  if (action === 'focus-session') {
    return handleFocusSession(body);
  }
  if (action === 'reload') {
    return handleReload();
  }
  return { ok: false, error: 'invalid-action' };
};

/** 重置外部工作状态（单测隔离用） */
export const resetPetApiWorkStatus = (): void => {
  workStatus = null;
};

/** 锁校验复用导出（sleep 之外的占用判定入口） */
export { checkPetApiLock };
