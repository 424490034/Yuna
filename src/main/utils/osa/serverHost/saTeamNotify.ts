/**
 * saTeamNotify — 团队任务终态（completed / failed）的系统级通知。
 *
 * 挂在 sa-team 推送帧入口（teamIpc.broadcastSaTeamEvent）：任务状态**发生变化**且
 * 进入终态时经 Electron Notification 弹 OS 级通知（SA 窗口没开着也能收到）。
 * 去重规则：
 *  - Map 记录每个任务最近一次广播的状态，状态不变不重发（同一终态只发一次）；
 *  - 主进程重启后登记为空，每任务首帧只登记不弹（避免重启风暴）。
 * 群名说明：SA 聊天列表（chats）存在渲染层 localStorage，主进程读不到，
 * 因此通知正文只带任务标题，不带群名。
 */
import { Notification } from 'electron';

/** 只对 SA 群聊团队命名空间生效（与 teamIpc 的调用白名单一致） */
const TEAM_ID_PATTERN = /^sa-group:\d+$/;

/** 视为终态、需要弹系统通知的任务状态 → 通知正文前缀（failed 为前向兼容） */
const NOTIFY_STATUS: Record<string, string> = {
  completed: '✅ 任务完成',
  failed: '❌ 任务失败',
};

/** 状态登记容量上限（防长期运行下 Map 无界增长；超限淘汰最早登记） */
const LAST_STATUS_CAPACITY = 500;

/** 上次状态登记：taskId → 最近一次广播的任务状态 */
const lastStatusByTaskId = new Map<string, string>();

/** 从推送帧解析出合法的团队任务载荷（非 team/task 帧、非 sa-group 命名空间、坏任务体均返回 null） */
export function parseTeamTaskFrame(frame: Record<string, unknown>): {
  teamId: string;
  taskId: string;
  status: string;
  title: string;
} | null {
  if (!frame || typeof frame !== 'object') return null;
  if (frame.type !== 'team/task') return null;
  const teamId = String(frame.teamId ?? '');
  if (!TEAM_ID_PATTERN.test(teamId)) return null;
  const task = frame.task;
  if (!task || typeof task !== 'object') return null;
  const t = task as Record<string, unknown>;
  const taskId = String(t.id ?? '').trim();
  if (!taskId) return null;
  const status = String(t.status ?? '');
  const title = String(t.title ?? '').trim() || '（无标题）';
  return { teamId, taskId, status, title };
}

/** 构造通知正文（终态返回文案，非终态返回 null） */
export function buildTaskNotifyBody(status: string, title: string): string | null {
  const prefix = NOTIFY_STATUS[status];
  if (!prefix) return null;
  return `${prefix}：${title}`;
}

/** 评估一帧 team/task 是否需要弹系统通知；需要则登记新状态并返回通知正文 */
export function evaluateTaskNotify(frame: Record<string, unknown>): string | null {
  const task = parseTeamTaskFrame(frame);
  if (!task) return null;
  const prev = lastStatusByTaskId.get(task.taskId);
  // 登记最新状态（含重启后首帧：只登记不发，避免重启风暴）
  lastStatusByTaskId.set(task.taskId, task.status);
  // 容量兜底：超限淘汰最早登记（Map 迭代序即插入序）
  if (lastStatusByTaskId.size > LAST_STATUS_CAPACITY) {
    const oldest = lastStatusByTaskId.keys().next();
    if (!oldest.done) lastStatusByTaskId.delete(oldest.value);
  }
  // 状态未变化：不重复通知
  if (prev === task.status) return null;
  // 无上次登记（服务重启后首帧 / 新任务首帧）：只登记不发，避免重启风暴
  if (prev === undefined) return null;
  return buildTaskNotifyBody(task.status, task.title);
}

/** 弹系统通知并挂点击聚焦 SA 窗口（Notification 须在 app ready 之后使用：
 *  broadcastSaTeamEvent 的通知挂接发生在 teamIpc.registerSaTeamIpc，而它在
 *  main.ts 的 app.on('ready') 回调里被调用，因此这里必然晚于 ready） */
function showTaskNotification(body: string): void {
  try {
    const notification = new Notification({ title: '团队任务', body });
    // 点击通知聚焦 SA 窗口（全局单例，已开则聚焦；懒加载避免模块加载期引入重依赖）
    notification.on('click', () => {
      void import('../../routerWin/ide/yunaAppWindow')
        .then(({ openYunaOsaWindow }) => {
          openYunaOsaWindow();
        })
        .catch(() => {
          /* 聚焦失败静默：通知本体已达成目标 */
        });
    });
    notification.show();
  } catch {
    // 通知失败不影响推送主链路（无通知能力的环境）
  }
}

/** 推送帧通知入口：终态状态变化时弹系统通知（仅此一个副作用入口） */
export function notifySaTeamTask(frame: Record<string, unknown>): void {
  const body = evaluateTaskNotify(frame);
  if (body) showTaskNotification(body);
}

/** 测试专用：清空状态登记 */
export function resetSaTeamNotifyForTest(): void {
  lastStatusByTaskId.clear();
}
