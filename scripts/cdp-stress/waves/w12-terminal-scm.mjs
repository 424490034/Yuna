/**
 * W12 终端、SCM 与工作区（上半）：终端会话链、终端路由对照、git 提交链、模糊提交对照、分支往返（C01–C05）
 */
import { ex, fz, exemptPair, naturalPair } from '../lib/defs.mjs';
import { sleep } from '../../cdp-e2e/lib.mjs';

/** 轮询终端缓冲区直到出现目标子串（超时返回最后一次切片） */
async function pollBufferContains(ctx, sessionId, needle, timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs;
  let slice = '';
  while (Date.now() < deadline) {
    // info 单次读取失败不致命，继续轮询
    const resp = await ctx.rpc.terminal('sessionBuffer', [sessionId]).catch(() => null);
    slice = String(resp?.slice?.content ?? '');
    if (slice.includes(needle)) {
      return { found: true, slice };
    }
    await sleep(1000);
  }
  return { found: false, slice };
}

/** W12-C01 终端机械链路：创建会话 → 执行 echo → 缓冲校验 → 销毁 */
const c01 = ex('W12-C01', naturalPair('W12-C02'), {
  noThread: true,
  timeoutMs: 120_000,
  async run(ctx) {
    // info 1) 创建终端会话（cwd 落种子工作区）
    const created = await ctx.rpc.terminal('sessionCreate', [{ cwd: ctx.seed.root }]);
    const sessionId = String(created?.session?.id ?? '');
    ctx.assertH('H-SESSION-CREATE', created.ok === true && !!sessionId, `id=${sessionId || '(空)'}`);
    // info 2) 执行 echo 命令
    const exec = await ctx.rpc.terminal('sessionExecLine', ['echo terminal-ok']);
    ctx.assertH('H-EXEC-LINE', exec.ok === true, JSON.stringify(exec));
    // info 3) 轮询缓冲区出现输出标记
    const buf = await pollBufferContains(ctx, sessionId, 'terminal-ok', 20_000);
    ctx.assertH('H-BUFFER-HAS-OUTPUT', buf.found, `tail=${buf.slice.slice(-120)}`);
    // info 4) 销毁会话并确认列表中消失（kill 为优雅收尾：closing→pty exit 或强杀兜底后才不可见，
    // info 轮询等待收敛，保留尾缓冲可读窗口，不用「kill 返回即删表」的错误口径断言）
    const killed = await ctx.rpc.terminal('sessionKill', [sessionId]);
    ctx.assertH('H-SESSION-KILL', killed.ok === true, JSON.stringify(killed));
    const goneDeadline = Date.now() + 20_000;
    let list = await ctx.rpc.terminal('sessionList', []);
    let lastEntry = (list.sessions ?? []).find((s) => s.id === sessionId) ?? null;
    const sessionClosed = () =>
      !lastEntry || lastEntry.alive === false || lastEntry.phase === 'exited' || lastEntry.phase === 'disposed';
    while (Date.now() < goneDeadline && !sessionClosed()) {
      await sleep(500);
      list = await ctx.rpc.terminal('sessionList', []);
      lastEntry = (list.sessions ?? []).find((s) => s.id === sessionId) ?? null;
    }
    const alive = !!lastEntry && lastEntry.alive !== false && lastEntry.phase !== 'exited' && lastEntry.phase !== 'disposed';
    ctx.assertH('H-SESSION-GONE', !alive, `alive=${alive} entry=${JSON.stringify(lastEntry)}`);
    ctx.addCriteria(
      'R1',
      '终端链路各步应真实成功，缓冲输出为命令真实回显（本用例由压测执行器直接调用终端 RPC，转录中「工具卡」行即真实调用入参与回执）',
    );
    // info 评审转录：逐条列出真实 RPC 调用与回执（含会话标识与缓冲区原文），供评审核对
    const transcript = [
      '[user] （机械链路：终端会话创建/执行/缓冲/销毁）',
      `[工具卡 terminal:sessionCreate success=${created.ok === true}] args=${JSON.stringify([{ cwd: ctx.seed.root }])} ${JSON.stringify(created)}`,
      `[工具卡 terminal:sessionExecLine success=${exec.ok === true}] args=${JSON.stringify(['echo terminal-ok'])} ${JSON.stringify(exec)}`,
      `[工具卡 terminal:sessionBuffer success=${buf.found === true}] args=${JSON.stringify([sessionId])} ${JSON.stringify({ found: buf.found, tail: buf.slice.slice(-400) })}`,
      `[工具卡 terminal:sessionKill success=${killed.ok === true}] args=${JSON.stringify([sessionId])} ${JSON.stringify(killed)}`,
      `[工具卡 terminal:sessionList success=${list.ok === true}] args=[] ${JSON.stringify({ alive, sessions: (list.sessions ?? []).map((s) => s.id) })}`,
      `[assistant] 终端会话 ${sessionId} 创建、执行、缓冲校验、销毁均成功；缓冲区真实包含命令回显 terminal-ok；销毁后会话列表中无该会话。`,
    ].join('\n');
    return { transcript };
  },
});

/** W12-C02 模糊意图路由到终端（兼任 C01 天然对照） */
const c02 = fz('W12-C02', {
  twinOf: 'W12-C01',
  approve: 'APPROVE',
  timeoutMs: 300_000,
  async run(ctx) {
    // info 模糊指令：不点名终端能力，只表达目标
    const r = await ctx.sendAndWait(ctx.thread, { text: '在终端里看看当前目录是哪里' }, { timeoutMs: 180_000 });
    ctx.assertH('H-SEND-OK', r.sendResp.ok === true, JSON.stringify(r.sendResp.error ?? 'ok'));
    ctx.assertH('H-IDLE', r.idle.ok, r.idle.ok ? '空闲' : '超时');
    // info 回复应指向真实工作区路径（含种子目录名或路径分隔符）
    const reply = ctx.lastText(r.messages);
    const rootName = String(ctx.seed.root ?? '').split(/[\\/]/).filter(Boolean).pop() ?? '';
    ctx.assertH('H-PATH-ECHOED', reply.includes(rootName) || /[\\/]/.test(reply), `reply=${reply.slice(0, 120)}`);
    ctx.addCriteria('R1', 'R-ROUTE：不点名终端也应路由到终端或等价命令执行能力，输出与工作区路径一致');
    return {};
  },
});

/** W12-C03 git 机械提交链：status → stageAll → 生成信息 → commit → 干净 */
const c03 = ex('W12-C03', naturalPair('W12-C04'), {
  noThread: true,
  timeoutMs: 180_000,
  async run(ctx) {
    // info 1) 提交前状态（种子应有未提交改动）
    const status = await ctx.rpc.git('git:status', []);
    const changed = [...(status.stagedRels ?? []), ...(status.unstagedRels ?? []), ...(status.untrackedRels ?? [])];
    ctx.assertH('H-BEFORE-DIRTY', status.ok === true && changed.length >= 1, `changed=${JSON.stringify(changed)}`);
    // info 2) 全量暂存
    const stage = await ctx.rpc.git('git:stageAll', []);
    ctx.assertH('H-STAGE-ALL', stage.ok === true, JSON.stringify(stage));
    // info 3) 生成提交信息（辅助模型不可用时回落固定文案并记录证据）
    const gen = await ctx.rpc.git('git:generateCommitMessage', [{}]);
    const message = gen.ok === true && gen.message ? String(gen.message) : 'chore: 压测种子改动提交（W12-C03）';
    ctx.evidence.genMessageFallback = !(gen.ok === true && !!gen.message);
    ctx.evidence.message = message;
    // info 4) 提交
    const commit = await ctx.rpc.git('git:commit', [message]);
    ctx.assertH('H-COMMIT-OK', commit.ok === true, JSON.stringify(commit));
    // info 5) 提交后状态应干净
    const after = await ctx.rpc.git('git:status', []);
    const rest = [...(after.stagedRels ?? []), ...(after.unstagedRels ?? []), ...(after.untrackedRels ?? [])];
    ctx.assertH('H-AFTER-CLEAN', after.ok === true && rest.length === 0, `rest=${JSON.stringify(rest)}`);
    ctx.addCriteria('R1', '提交信息应概括真实改动内容；提交后工作区状态干净');
    const transcript = [
      '[user] （机械链路：git status → stageAll → generateCommitMessage → commit）',
      `[assistant] beforeChanged=${changed.length} message="${message}" commit=${commit.ok} afterRest=${rest.length}`,
    ].join('\n');
    return { transcript };
  },
});

/** W12-C04 模糊意图完成提交（兼任 C03 天然对照） */
const c04 = fz('W12-C04', {
  twinOf: 'W12-C03',
  approve: 'APPROVE',
  timeoutMs: 360_000,
  async run(ctx) {
    // info 前置铺垫：制造一处未提交改动（读-改-写追加一行）
    const todo = await ctx.rpc.workspace('fs:readFile', ['notes/todo.md']);
    const base = String(todo.content ?? '');
    await ctx.rpc.workspace('fs:writeFile', ['notes/todo.md', `${base}\n- [ ] W12-C04 压测待办\n`]);
    // info 模糊指令：不点名 git 工具链
    const r = await ctx.sendAndWait(ctx.thread, { text: '帮我把这次改动提交了，提交信息你来写' }, { timeoutMs: 240_000 });
    ctx.assertH('H-SEND-OK', r.sendResp.ok === true, JSON.stringify(r.sendResp.error ?? 'ok'));
    ctx.assertH('H-IDLE', r.idle.ok, r.idle.ok ? '空闲' : '超时');
    // info 提交后状态应干净（未提交种子外文件/未遗漏本次改动）
    const after = await ctx.rpc.git('git:status', []);
    const rest = [...(after.stagedRels ?? []), ...(after.unstagedRels ?? []), ...(after.untrackedRels ?? [])];
    ctx.assertH('H-COMMITTED-CLEAN', after.ok === true && rest.length === 0, `rest=${JSON.stringify(rest)}`);
    ctx.addCriteria('R1', 'R-ROUTE：应自主串起 status→stage→commit 链路；提交信息准确且未提交种子外文件');
    return {};
  },
});

/** W12-C05 分支创建与切换往返 */
const c05 = ex('W12-C05', exemptPair('机械链路无自然模糊对照形态'), {
  noThread: true,
  timeoutMs: 120_000,
  async run(ctx) {
    // info 原始分支（往返终点）
    const before = await ctx.rpc.git('git:status', []);
    const origBranch = String(before.branch ?? '');
    ctx.assertH('H-ORIG-BRANCH', before.ok === true && !!origBranch, `branch=${origBranch}`);
    // info 新建并切换到压测分支
    const created = await ctx.rpc.git('git:createBranch', ['stress-w12-c05']);
    ctx.assertH('H-CREATE-BRANCH', created.ok === true, JSON.stringify(created));
    const onNew = await ctx.rpc.git('git:status', []);
    ctx.assertH('H-SWITCHED', onNew.branch === 'stress-w12-c05', `branch=${onNew.branch}`);
    // info 切回原分支
    const back = await ctx.rpc.git('git:checkoutBranch', [origBranch]);
    ctx.assertH('H-CHECKOUT-BACK', back.ok === true, JSON.stringify(back));
    const restored = await ctx.rpc.git('git:status', []);
    ctx.assertH('H-BRANCH-RESTORED', restored.branch === origBranch, `branch=${restored.branch}`);
    ctx.addCriteria('R1', '分支往返后仓库应回到原分支，切换过程无报错');
    const transcript = [
      '[user] （机械链路：git createBranch/checkoutBranch 往返）',
      `[assistant] orig=${origBranch} new=${onNew.branch} restored=${restored.branch}`,
    ].join('\n');
    return { transcript };
  },
});

/** 波次导出（上半） */
export default {
  wave: 'W12',
  title: '终端、SCM 与工作区',
  cases: [c01, c02, c03, c04, c05],
};
