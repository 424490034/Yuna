/**
 * expertTeamBridge.test — 专家团任务板接线：Lead 规划任务写入 Team Core、专家 claim/complete、
 * 依赖未完成不可 claim、完成前置后依赖解锁。
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTeamCoreRoot } from './teamCoreStore';
import {
  claimExpertTask,
  completeExpertTask,
  initExpertTeamBoard,
  readExpertTeamBoard,
} from './expertTeamBridge';

/** 临时目录 */
let root = '';

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'expert-team-test-'));
  setTeamCoreRoot(root);
});

afterEach(() => {
  try {
    rmSync(root, { recursive: true, force: true });
  } catch {
    /* 清理失败忽略 */
  }
});

/** 初始化一轮专家计划：lead 规划 A 与依赖 A 的 B，分别指派给两个专家 */
async function setupBoard() {
  return initExpertTeamBoard({
    threadId: 'thread-1',
    workspace: 'D:\\repo',
    members: [
      { id: 'lead', name: 'lead', isLead: true },
      { id: 'fe-1', name: '前端专家', isLead: false },
      { id: 'be-1', name: '后端专家', isLead: false },
    ],
    planTasks: [
      { key: 'a', title: '搭骨架', description: 'A 任务', expertId: 'fe-1' },
      { key: 'b', title: '写接口', description: 'B 任务', dependsOn: ['a'], expertId: 'be-1' },
    ],
  });
}

describe('expertTeamBridge 专家团任务板', () => {
  it('计划写入 Team Core：任务数、依赖与 owner 映射正确', async () => {
    const board = await setupBoard();
    expect(board.tasks).toHaveLength(2);
    const taskA = board.tasks.find((t) => t.id === board.byKey.a);
    const taskB = board.tasks.find((t) => t.id === board.byKey.b);
    expect(taskA?.ownerId).toBe('fe-1');
    expect(taskB?.dependsOn).toEqual([board.byKey.a]);
    expect((await readExpertTeamBoard(board.teamId)).length).toBe(2);
  });

  it('依赖未完成时 claim 被拒；前序 complete 后依赖任务可 claim 并完成', async () => {
    const board = await setupBoard();
    const taskA = board.tasks.find((t) => t.id === board.byKey.a)!;
    const taskB = board.tasks.find((t) => t.id === board.byKey.b)!;
    // B 依赖 A，A 未完成 → claim B 应失败
    const blocked = await claimExpertTask({ teamId: board.teamId, expertId: 'be-1', taskId: taskB.id, expectedRevision: taskB.revision });
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) expect(blocked.error).toMatch(/BLOCKED|依赖/);
    // A 认领并完成
    const claimA = await claimExpertTask({ teamId: board.teamId, expertId: 'fe-1', taskId: taskA.id, expectedRevision: taskA.revision });
    expect(claimA.ok).toBe(true);
    if (!claimA.ok) return;
    const doneA = await completeExpertTask({ teamId: board.teamId, expertId: 'fe-1', taskId: taskA.id, expectedRevision: claimA.task.revision });
    expect(doneA.ok).toBe(true);
    // 重新读板：B 仍是 pending，现依赖已满足 → claim 成功
    const list = await readExpertTeamBoard(board.teamId);
    const latestB = list.find((t) => t.id === board.byKey.b)!;
    const claimB = await claimExpertTask({ teamId: board.teamId, expertId: 'be-1', taskId: latestB.id, expectedRevision: latestB.revision });
    expect(claimB.ok).toBe(true);
    if (claimB.ok) expect(claimB.task.ownerId).toBe('be-1');
  });

  it('非 owner 不能 claim 已被指派的任务', async () => {
    const board = await setupBoard();
    const taskA = board.tasks.find((t) => t.id === board.byKey.a)!;
    const wrong = await claimExpertTask({ teamId: board.teamId, expertId: 'be-1', taskId: taskA.id, expectedRevision: taskA.revision });
    expect(wrong.ok).toBe(false);
    if (!wrong.ok) expect(wrong.error).toMatch(/FORBIDDEN|已经/);
  });
});
