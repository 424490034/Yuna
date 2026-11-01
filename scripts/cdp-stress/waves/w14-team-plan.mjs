/**
 * W14 子代理与团队（冒烟级，下半）：team 模式计划卡出现、计划审批放行进入执行（C04–C05）
 */
import { fz, ex, exemptPair } from '../lib/defs.mjs';
import { sleep } from '../../cdp-e2e/lib.mjs';

/** 轮询团队计划评审卡在 DOM 中出现（并顺带放行工具审批避免卡门） */
async function waitTeamPlanCard(ctx, timeoutMs = 120_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    // info 巡检工具审批：团队编排过程中的审批直接放行，防止计划卡被门控阻塞
    const pending = await ctx.rpc.chat('chat:pendingInteractions', [ctx.thread]).catch(() => null);
    for (const item of pending?.items ?? []) {
      if (item.kind === 'tool_approval') {
        await ctx.rpc.chat('agent:toolApprovalRespond', [{ approvalId: item.id, approved: true }]);
      }
    }
    // info DOM 探测计划评审卡与任务条目
    const probe = await ctx.cdp.evalJs(`(() => {
      const card = document.querySelector('.ref-team-plan-review');
      if (!card) return null;
      return { tasks: card.querySelectorAll('.ref-team-plan-task').length };
    })()`).catch(() => null);
    if (probe) {
      return probe;
    }
    await sleep(2000);
  }
  return null;
}

/** 发起 team 模式会话（三人小组规划 docs 结构） */
async function sendTeamPlanRequest(ctx) {
  // info team 模式发送：经编排器分流
  const resp = await ctx.send(ctx.thread, {
    text: '组一个三人小组，一起规划一下 docs 目录的结构方案，先给出计划再执行',
    mode: 'team',
  });
  ctx.assertH('H-TEAM-SEND', resp.ok === true, JSON.stringify(resp.error ?? 'ok'));
  return resp;
}

/** W14-C04 team 模式发起 → 团队计划卡出现 */
const c04 = fz('W14-C04', {
  approve: 'APPROVE',
  timeoutMs: 360_000,
  async run(ctx) {
    // info 计划卡等待期间线程保持挂起属预期，跳过全局空闲巡检
    ctx.skipIdleCheck = true;
    // info 发起团队会话并等待计划卡
    await sendTeamPlanRequest(ctx);
    const card = await waitTeamPlanCard(ctx, 180_000);
    // info 计划卡出现且含角色任务条目
    ctx.assertH('H-TEAM-PLAN-CARD', !!card, card ? `tasks=${card.tasks}` : '180s 内未出现 .ref-team-plan-review 计划卡');
    ctx.assertH('H-TEAM-PLAN-TASKS', !!card && card.tasks >= 1, `tasks=${card?.tasks ?? 0}`);
    // info 清理：中止团队会话避免挂起泄漏
    await ctx.rpc.chat('chat:abort', [ctx.thread]).catch(() => undefined);
    ctx.addCriteria('R1', '团队计划应体现多人角色分工（不同角色承担不同任务），方案围绕 docs 结构展开');
    return {};
  },
});

/** W14-C05 team 计划审批卡 APPROVE → 计划进入执行 */
const c05 = ex('W14-C05', exemptPair('冒烟场景驱动无自然模糊对照形态'), {
  approve: 'APPROVE',
  timeoutMs: 480_000,
  async run(ctx) {
    // info 发起团队会话并等待计划卡
    await sendTeamPlanRequest(ctx);
    const card = await waitTeamPlanCard(ctx, 180_000);
    ctx.assertH('H-TEAM-PLAN-CARD', !!card, card ? `tasks=${card.tasks}` : '180s 内未出现计划卡');
    // info 点击计划卡上的批准按钮（.ref-plan-review-build 为主按钮）
    let clicked = false;
    if (card) {
      clicked = await ctx.cdp.evalJs(`(() => {
        const btn = document.querySelector('.ref-team-plan-review .ref-plan-review-build');
        if (!btn || btn.disabled) return false;
        btn.scrollIntoView({ block: 'center' });
        btn.click();
        return true;
      })()`).catch(() => false);
    }
    ctx.assertH('H-APPROVE-CLICKED', clicked === true, `clicked=${clicked}`);
    // info 批准后计划应进入执行并最终收敛（工具审批由 APPROVE 策略自动放行）
    const idle = await ctx.idle(ctx.thread, 300_000);
    ctx.assertH('H-EXEC-IDLE', idle.ok, idle.ok ? '空闲' : `超时 pendingUnhandled=${idle.pendingUnhandled}`);
    // info 执行痕迹：团队任务卡或阶段文案应出现在 DOM/回复中
    const execProbe = await ctx.cdp.evalJs(`(() => ({
      taskCards: document.querySelectorAll('.ref-sub-agent-task-card').length,
      planDone: !!document.querySelector('.ref-plan-review-built'),
    }))()`).catch(() => null);
    ctx.evidence.execProbe = execProbe;
    ctx.assertH(
      'H-EXEC-PROGRESS',
      !!execProbe && (execProbe.taskCards >= 1 || execProbe.planDone === true),
      `probe=${JSON.stringify(execProbe)}`,
    );
    ctx.addCriteria('R1', '批准后执行过程应与计划一致（角色按计划分工推进 docs 结构方案）');
    return {};
  },
});

/** 波次导出（下半） */
export default {
  wave: 'W14',
  title: '子代理与团队（冒烟级）',
  cases: [c04, c05],
};
