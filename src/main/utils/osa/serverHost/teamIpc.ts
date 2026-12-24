/**
 * teamIpc — Super-agent 窗口与 IDE Team Core 的 IPC 通道（仅推送 / 订阅，不走 HTTP 长连接）。
 *
 * 为什么需要它：SA 群聊的团队任务板唯一权威在 IDE 侧（Team Core），但 SA 窗口没有 osa-bridge 令牌、
 * 也不应该把令牌交给渲染层。因此这里由 IDE 主进程提供一组受控 IPC：
 *   - sa-team:invoke : SA 窗口调用 Team Core 动作（只接受 team.* 动作、只限 sa-group: 命名空间）
 *   - sa-team:event  : IDE 主进程 → SA 窗口的推送帧（订阅时先拉一次全量快照消除竞态）
 * 通道号固定，全部调用主进程内完成，不建立任何 HTTP 连接。
 */
import { app, ipcMain } from 'electron';
import path from 'node:path';
import { setTeamBroadcaster } from './teamBroadcast';
import { setTeamCoreRoot } from '../../aiRuntime/ide/team/teamCoreStore';
import { notifySaTeamTask } from './saTeamNotify';
import type { TeamBridgeEnvelope } from '../../aiRuntime/ide/team/teamCoreBridge';

/** 允许的桥动作白名单 */
const TEAM_ACTIONS = new Set(['team.snapshot', 'team.list', 'team.get', 'team.update', 'team.stats', 'team.archive', 'team.report']);
/** 只允许 SA 群聊团队命名空间，防止渲染层越权访问 IDE 专家团团队 */
const TEAM_ID_PATTERN = /^sa-group:\d+$/;
/** IPC 通道名：调用与推送 */
export const SA_TEAM_INVOKE_CHANNEL = 'sa-team:invoke';
/** IDE → SA 窗口推送帧的通道名 */
export const SA_TEAM_EVENT_CHANNEL = 'sa-team:event';

/** 订阅者登记：windowId → 推送发送函数 */
const subscribers = new Map<number, (frame: Record<string, unknown>) => void>();

/** 向所有 SA 订阅窗口广播一帧（失败静默，单窗关闭不拖垮推送） */
export function broadcastSaTeamEvent(frame: Record<string, unknown>): void {
  // 团队任务终态系统通知（内部自带 sa-group 命名空间门禁与状态变化去重）
  notifySaTeamTask(frame);
  for (const [id, send] of subscribers) {
    try {
      send({ ...frame, at: Date.now() });
    } catch {
      subscribers.delete(id);
    }
  }
}

/** 校验调用者传入的 action / envelope；不合法返回错误文本 */
function validateInvoke(input: unknown): { action: string; env: TeamBridgeEnvelope } | { error: string } {
  if (!input || typeof input !== 'object') return { error: '缺少参数对象' };
  const obj = input as { action?: unknown; env?: unknown };
  const action = String(obj.action ?? '');
  if (!TEAM_ACTIONS.has(action)) return { error: `不允许的动作：${action}` };
  const env = obj.env as TeamBridgeEnvelope | undefined;
  if (!env || typeof env !== 'object') return { error: '缺少 envelope' };
  if (!TEAM_ID_PATTERN.test(String(env.teamId ?? ''))) return { error: 'teamId 必须是 sa-group:<群号>' };
  return { action, env };
}

/** 注册 IPC 通道（应用启动时调用一次；重复注册先清旧 handler） */
export function registerSaTeamIpc(): void {
  setTeamBroadcaster(broadcastSaTeamEvent);
  // 根目录按 Electron userData 初始化（Team Core 持久化落盘位置）
  const root = path.join(app.getPath('userData'), 'team-core');
  setTeamCoreRoot(root);
  ipcMain.removeHandler(SA_TEAM_INVOKE_CHANNEL);
  ipcMain.handle(SA_TEAM_INVOKE_CHANNEL, async (_event, input: unknown) => {
    const v = validateInvoke(input);
    if ('error' in v) return { ok: false, code: 'TEAM_TASK_INVALID', error: v.error };
    // 懒加载 Team Core，避免 IPC 模块加载期引入重型依赖
    const { handleTeamBridgeAction } = await import('../../aiRuntime/ide/team/teamCoreBridge');
    return handleTeamBridgeAction(v.action, v.env);
  });
  ipcMain.removeAllListeners(`${SA_TEAM_EVENT_CHANNEL}:subscribe`);
  ipcMain.removeAllListeners(`${SA_TEAM_EVENT_CHANNEL}:unsubscribe`);
  ipcMain.on(`${SA_TEAM_EVENT_CHANNEL}:subscribe`, (event) => {
    const wc = event.sender;
    const send = (frame: Record<string, unknown>): void => {
      if (!wc.isDestroyed()) wc.send(SA_TEAM_EVENT_CHANNEL, frame);
    };
    subscribers.set(wc.id, send);
    // 立即发一帧 subscribed 通知（前端收到后主动拉一次全量快照）
    send({ type: 'sa-team:subscribed', at: Date.now() });
    wc.once('destroyed', () => {
      subscribers.delete(wc.id);
    });
  });
  ipcMain.on(`${SA_TEAM_EVENT_CHANNEL}:unsubscribe`, (event) => {
    subscribers.delete(event.sender.id);
  });
}

/** 清空全部订阅（窗口全部关闭 / 测试） */
export function clearSaTeamSubscribers(): void {
  subscribers.clear();
}

/** 当前订阅窗口数（诊断 / 测试用） */
export function saTeamSubscriberCount(): number {
  return subscribers.size;
}
