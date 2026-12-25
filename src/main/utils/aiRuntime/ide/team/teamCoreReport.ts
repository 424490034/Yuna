/**
 * teamCoreReport — 团队任务板周报（纯函数，无 IO）。
 *
 * 输入一份 Team Core 快照与本地「周一 00:00 ~ 下周一 00:00」的区间，输出 Markdown 周报：
 * 概览、成员产出、本周完成、本周新建、仍未完成。归档任务同样参与统计（按完成时间落到对应周）。
 */
import type { TeamSnapshot, TeamTask } from './teamCoreBoard';

/** 周报生成输入 */
export interface TeamWeeklyReportInput {
  /** Team Core 快照（含归档任务：周报按完成时间统计） */
  snapshot: TeamSnapshot;
  /** 周区间起（本地周一 00:00，含） */
  from: number;
  /** 周区间止（下周一 00:00，不含） */
  to: number;
  /** 生成时间（ms） */
  now: number;
}

/** 两位数字补零 */
function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

/** 本地时间 → YYYY-MM-DD */
export function formatReportDate(ms: number): string {
  // 本地时间对象
  const date = new Date(ms);
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

/** 本地时间 → YYYY-MM-DD HH:mm */
function formatReportDateTime(ms: number): string {
  // 本地时间对象
  const date = new Date(ms);
  return `${formatReportDate(ms)} ${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

/** 列表项里的单行文本：换行折成空格，避免撑破 Markdown 列表 */
function inlineText(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/** 任务负责人的可读称呼：子代理归到根成员名下；未认领为「未认领」 */
function ownerLabel(snapshot: TeamSnapshot, task: TeamTask): string {
  if (!task.ownerId) return '未认领';
  // 成员 id → 团队内称呼
  const byId = new Map(snapshot.roster.members.map((member) => [member.id, member.name]));
  if (task.ownerId.startsWith('sub:')) {
    // 子代理路径的根成员 id（sub:<成员 id>/sub-N）
    const rootId = task.ownerId.slice(4).split('/')[0];
    return `${byId.get(rootId) ?? rootId}（子代理）`;
  }
  return byId.get(task.ownerId) ?? task.ownerName ?? task.ownerId;
}

/** 统计某成员名下的任务：总数与已完成数（子代理产出归到根成员） */
function memberTally(snapshot: TeamSnapshot, tasks: TeamTask[], memberId: string): { total: number; done: number } {
  // 属于该成员（含其子代理）的任务数
  let total = 0;
  // 其中已完成的任务数
  let done = 0;
  for (const task of tasks) {
    // 任务归属的根成员 id
    const rootId = task.ownerId.startsWith('sub:') ? task.ownerId.slice(4).split('/')[0] : task.ownerId;
    if (rootId !== memberId) continue;
    total += 1;
    if (task.status === 'completed') done += 1;
  }
  return { total, done };
}

/** 生成一周的团队任务板 Markdown 周报 */
export function buildTeamWeeklyReport(input: TeamWeeklyReportInput): string {
  const { snapshot, from, to, now } = input;
  // 有效任务：未删除；归档任务也保留，按完成时间落入对应周
  const tasks = snapshot.tasks.filter((task) => !task.deleted);
  // 本周完成的任务（按完成时间升序）
  const completed = tasks
    .filter((task) => task.completedAt !== undefined && task.completedAt >= from && task.completedAt < to)
    .sort((a, b) => (a.completedAt ?? 0) - (b.completedAt ?? 0));
  // 本周新建的任务（按创建时间升序）
  const created = tasks.filter((task) => task.createdAt >= from && task.createdAt < to).sort((a, b) => a.createdAt - b.createdAt);
  // 当前进行中的任务
  const doing = tasks.filter((task) => task.status === 'in_progress');
  // 当前待认领的任务
  const pending = tasks.filter((task) => task.status === 'pending');

  // 报告行：逐行拼接后再统一换行
  const lines: string[] = [];
  lines.push(`# 团队周报 · ${formatReportDate(from)} ~ ${formatReportDate(to)}`);
  lines.push('');
  lines.push(`团队：${snapshot.teamId}`);
  lines.push(`生成时间：${formatReportDateTime(now)}`);
  lines.push('');
  lines.push('## 概览');
  lines.push('');
  lines.push(`- 本周完成：${completed.length} 项`);
  lines.push(`- 本周新建：${created.length} 项`);
  lines.push(`- 当前进行中：${doing.length} 项`);
  lines.push(`- 当前待认领：${pending.length} 项`);
  lines.push('');
  lines.push('## 成员产出');
  lines.push('');
  lines.push('| 成员 | 本周完成 | 累计完成 | 全部任务 | 完成率 |');
  lines.push('| --- | ---: | ---: | ---: | ---: |');
  for (const member of snapshot.roster.members) {
    // 该成员累计的任务与完成数
    const tally = memberTally(snapshot, tasks, member.id);
    // 该成员本周完成的任务数
    const weekDone = completed.filter((task) => {
      // 任务归属的根成员 id
      const rootId = task.ownerId.startsWith('sub:') ? task.ownerId.slice(4).split('/')[0] : task.ownerId;
      return rootId === member.id;
    }).length;
    // 累计完成率（没有任务时为 0）
    const rate = tally.total > 0 ? Math.round((tally.done / tally.total) * 100) : 0;
    lines.push(`| ${inlineText(member.name)} | ${weekDone} | ${tally.done} | ${tally.total} | ${rate}% |`);
  }
  lines.push('');
  lines.push('## 本周完成的任务');
  lines.push('');
  if (!completed.length) lines.push('本周没有完成的任务。');
  for (const task of completed) {
    lines.push(`- ${task.id} ${inlineText(task.title)}（${ownerLabel(snapshot, task)} · ${formatReportDate(task.completedAt ?? now)} 完成）`);
  }
  lines.push('');
  lines.push('## 本周新建的任务');
  lines.push('');
  if (!created.length) lines.push('本周没有新建的任务。');
  for (const task of created) {
    lines.push(`- ${task.id} ${inlineText(task.title)}（${ownerLabel(snapshot, task)} · ${task.status === 'completed' ? '已完成' : task.status === 'in_progress' ? '进行中' : '待认领'}）`);
  }
  lines.push('');
  lines.push('## 仍未完成');
  lines.push('');
  const open = [...doing, ...pending];
  if (!open.length) lines.push('所有任务都已完成。');
  for (const task of open) {
    lines.push(`- ${task.id} ${inlineText(task.title)}（${ownerLabel(snapshot, task)} · ${task.status === 'pending' ? '待认领' : '进行中'}）`);
  }
  lines.push('');
  return lines.join('\n');
}
