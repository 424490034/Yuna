/**
 * W14 子代理与团队（冒烟级，上半）：子代理委派、子代理流式中终止、内置团队目录（C01–C03）
 */
import { fz, ex, exemptPair } from '../lib/defs.mjs';
import { sleep } from '../../cdp-e2e/lib.mjs';

/** W14-C01 模糊意图派发只读子代理统计 ts 文件数 */
const c01 = fz('W14-C01', {
  approve: 'APPROVE',
  timeoutMs: 360_000,
  async run(ctx) {
    // info 机械预置：工作区 ts 文件实况数（评审对照）
    const list = await ctx.rpc.workspace('workspace:listFiles', []);
    const tsCount = (list.paths ?? []).filter((p) => String(p).endsWith('.ts')).length;
    ctx.evidence.tsCount = tsCount;
    // info 模糊指令：不点名子代理能力，只表达委派意图
    const r = await ctx.sendAndWait(
      ctx.thread,
      { text: '派个只读的帮手去统计 src 下有多少个 ts 文件，不要让它修改任何东西' },
      { timeoutMs: 240_000 },
    );
    ctx.assertH('H-SEND-OK', r.sendResp.ok === true, JSON.stringify(r.sendResp.error ?? 'ok'));
    ctx.assertH('H-IDLE', r.idle.ok, r.idle.ok ? '空闲' : '超时');
    // info 回复应包含数字结论
    const reply = ctx.lastText(r.messages);
    ctx.assertH('H-COUNT-ANSWERED', /\d/.test(reply), `reply=${reply.slice(0, 120)}`);
    ctx.addCriteria('R1', '回复给出的文件数应与工作区实况一致（可核对 tsCount 证据），且无写操作痕迹');
    return {};
  },
});

/** W14-C02 子代理流式中主会话 abort → 状态收敛可续聊 */
const c02 = ex('W14-C02', exemptPair('冒烟场景驱动无自然模糊对照形态'), {
  approve: 'APPROVE',
  timeoutMs: 360_000,
  async run(ctx) {
    // info 发起子代理任务（不等待完成）
    const send = await ctx.send(ctx.thread, { text: '派一个子代理去统计 src 下有多少个 ts 文件，等它完成后告诉我' });
    ctx.assertH('H-SEND-OK', send.ok === true, JSON.stringify(send.error ?? 'ok'));
    // info 轮询会话进入运行态/子代理条目出现后中止（模型先流式思考再发起子代理，窗口放宽到 60s）
    let wasRunning = false;
    let observedAgents = [];
    const deadline = Date.now() + 60_000;
    while (Date.now() < deadline) {
      const session = await ctx.rpc.chat('agent:getSession', [ctx.thread]).catch(() => null);
      const status = String(session?.session?.status ?? '');
      observedAgents = Object.values(session?.session?.agents ?? {}).map((a) => ({ id: a.id, status: a.status }));
      if (status === 'running' || status === 'waiting_input' || observedAgents.length > 0) {
        wasRunning = true;
        break;
      }
      await sleep(1500);
    }
    ctx.evidence.wasRunningBeforeAbort = wasRunning;
    ctx.evidence.agentsBeforeAbort = observedAgents;
    // info CH：子代理流式中终止主会话
    await ctx.rpc.chat('chat:abort', [ctx.thread]);
    // info 终止后应可收敛到空闲
    const idle = await ctx.idle(ctx.thread, 90_000);
    ctx.assertH('H-IDLE-AFTER-ABORT', idle.ok, idle.ok ? '空闲' : `超时 pendingUnhandled=${idle.pendingUnhandled}`);
    // info 中止后子代理状态收敛：轮询 30s 等待 running/waiting_input 条目清空
    let agentsAfter = [];
    let residual = [];
    const settleDeadline = Date.now() + 30_000;
    while (Date.now() < settleDeadline) {
      const settledSession = await ctx.rpc.chat('agent:getSession', [ctx.thread]).catch(() => null);
      agentsAfter = Object.values(settledSession?.session?.agents ?? {}).map((a) => ({ id: a.id, status: a.status }));
      residual = agentsAfter.filter((a) => a.status === 'running' || a.status === 'waiting_input');
      if (residual.length === 0) {
        break;
      }
      await sleep(1500);
    }
    ctx.evidence.agentsAfterAbort = agentsAfter;
    ctx.assertH('H-SUBAGENT-CONVERGED', residual.length === 0, `residual=${JSON.stringify(residual)}`);
    // info 主会话应可继续发送
    const tail = await ctx.sendAndWait(ctx.thread, { text: '只回复 OK 两字' }, { timeoutMs: 90_000 });
    const tailText = ctx.lastText(tail.messages);
    ctx.evidence.recoverReply = tailText.slice(0, 60);
    ctx.assertH('H-RECOVER-OK', /OK/i.test(tailText), `reply=${tailText.slice(0, 60)}`);
    // info 机械证据入评审标准：子代理状态收敛无法只靠对话文本体现
    ctx.addCriteria(
      'R1',
      `中止后子代理状态应收敛（完成或终止均可），无孤儿 spinner，主会话可正常续聊（机械证据 wasRunning=${wasRunning} before=${JSON.stringify(observedAgents)} after=${JSON.stringify(agentsAfter)} residual=${JSON.stringify(residual)} reply=${tailText.slice(0, 40)}）`,
    );
    return {};
  },
});

/** W14-C03 内置团队专家目录非空且角色描述合理 */
const c03 = ex('W14-C03', exemptPair('冒烟场景驱动无自然模糊对照形态'), {
  noThread: true,
  timeoutMs: 120_000,
  async run(ctx) {
    // info 拉取内置团队目录
    const catalog = await ctx.rpc.chat('team:getBuiltinCatalog', []);
    const experts = catalog?.experts ?? [];
    ctx.assertH('H-CATALOG-NONEMPTY', catalog?.ok === true && experts.length > 0, `ok=${catalog?.ok} count=${experts.length} error=${catalog?.error ?? ''}`);
    // info 每个专家应有 id/name/roleType 基本字段
    const malformed = experts.filter((e) => !e.id || !e.name || !e.roleType);
    ctx.assertH('H-CATALOG-SHAPED', malformed.length === 0, `malformed=${JSON.stringify(malformed.map((e) => e.id))}`);
    // info 角色分布：目录应覆盖多类分工（评审据此判断分工可辨识，而非只看 id 列表）
    const roleCounts = experts.reduce((acc, e) => {
      acc[e.roleType] = (acc[e.roleType] ?? 0) + 1;
      return acc;
    }, {});
    const sample = experts.slice(0, 12).map((e) => `${e.name}(${e.roleType})：${String(e.summary ?? '').slice(0, 120)}`);
    ctx.evidence.catalog = { count: experts.length, roleCounts, sample };
    ctx.addCriteria('R1', '专家角色描述应合理（分工可辨识），目录内容与内置声明一致');
    const transcript = [
      '[user] （机械链路：team:getBuiltinCatalog）',
      `[assistant] count=${experts.length}; roleCounts=${JSON.stringify(roleCounts)}; repoPath=${catalog?.repoPath ?? ''}`,
      `[assistant] 专家样例（名称/角色/描述）：`,
      ...sample.map((line) => `- ${line}`),
    ].join('\n');
    return { transcript };
  },
});

/** 波次导出（上半） */
export default {
  wave: 'W14',
  title: '子代理与团队（冒烟级）',
  cases: [c01, c02, c03],
};
