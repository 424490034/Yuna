/**
 * W14 子代理与团队（冒烟级，下半）：team 模式计划卡出现、计划审批放行进入执行（C04–C05）
 */
import { fz, ex, exemptPair } from '../lib/defs.mjs';
import { sleep } from '../../cdp-e2e/lib.mjs';
import { respondPending, countUserMessages, flattenTranscript, assistantText } from '../lib/chat.mjs';

/** 团队计划场景的用户请求（发送与评审转录共用，保证转录首轮与真实输入一致） */
const TEAM_REQUEST_TEXT = '组一个三人小组，一起规划一下 docs 目录的结构方案，先给出计划再执行';

/** 团队执行收敛场景的请求：缩小单任务体量，保证快速模型下也能在预算内进入交付阶段 */
const TEAM_EXEC_REQUEST_TEXT = '组一个三人小组，用最小步骤完成：先给计划再执行。1) 只读盘点 docs 目录条目；2) 新建 docs/team-smoke-<时间戳>.md 写三行小结；3) 评审该文件。不要移动或重命名任何现有文件，不要大改。';

/** 轮询页面表达式为真（本波局部实现，共享库不改） */
async function waitForJs(ctx, expr, timeoutMs, stepMs = 500) {
  // info 截止时间
  const deadline = Date.now() + timeoutMs;
  // info 未满足则按步长重试
  while (Date.now() < deadline) {
    // info 读取表达式取值
    const ok = await ctx.cdp.evalJs(`Boolean(${expr})`).catch(() => false);
    if (ok) {
      return true;
    }
    await sleep(stepMs);
  }
  return false;
}

/** 通过真实模式菜单切到 team（团队时间线/计划卡仅在 composerMode=team 时渲染） */
async function selectTeamMode(ctx) {
  // info 打开模式菜单：点击当前可见的模式 chip
  const opened = await ctx.cdp.evalJs(`(() => {
    const chip = [...document.querySelectorAll('.ref-mode-chip')].find((el) => el.offsetParent !== null);
    if (!chip) return false;
    chip.click();
    return true;
  })()`).catch(() => false);
  if (!opened) {
    return false;
  }
  // info 等待团队模式行渲染
  const menuReady = await waitForJs(ctx, `document.querySelector('.ref-plus-menu-row--team')`, 10_000);
  if (!menuReady) {
    return false;
  }
  // info 点击团队模式行完成切换
  const selected = await ctx.cdp.evalJs(`(() => {
    const row = document.querySelector('.ref-plus-menu-row--team');
    if (!row || row.disabled) return false;
    row.click();
    return true;
  })()`).catch(() => false);
  if (!selected) {
    return false;
  }
  // info 校验模式 chip 已切到 team
  return waitForJs(
    ctx,
    `[...document.querySelectorAll('.ref-mode-chip')].some((el) => el.offsetParent !== null && el.classList.contains('ref-mode-chip--team'))`,
    10_000,
  );
}

/** 轮询团队计划评审卡在 DOM 中出现（并应答规划期各类挂起交互，避免计划卡被门控阻塞） */
async function waitTeamPlanCard(ctx, timeoutMs = 120_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    // info 规划期交互统一 allow-safe 应答：工具审批、计划提问（ask_plan_question）、用户输入
    // info 任一未应答都会让 lead 规划 Promise 永久挂起，计划卡不会出现
    await respondPending(ctx.rpc, ctx.thread, 'APPROVE').catch(() => 0);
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

/** 提取团队计划评审卡的 DOM 实况（计划摘要 + 任务角色分工 + 任务描述 + 验收标准） */
async function readTeamPlanCard(ctx) {
  return ctx.cdp.evalJs(`(() => {
    const card = document.querySelector('.ref-team-plan-review');
    if (!card) return null;
    // 计划摘要/预检摘要（计划卡正文区域）
    const overview = [...card.querySelectorAll('.ref-plan-review-overview')]
      .map((el) => (el.textContent ?? '').trim())
      .filter(Boolean)
      .join('\\n');
    // 预检结论标签（ok / needs_clarification）
    const verdict = (card.querySelector('.ref-team-plan-verdict')?.textContent ?? '').trim();
    // 任务条目：专家名、角色、任务描述、验收标准
    const tasks = [...card.querySelectorAll('.ref-team-plan-task')].map((task) => ({
      name: (task.querySelector('.ref-team-plan-task-name')?.textContent ?? '').trim(),
      role: (task.querySelector('.ref-team-plan-task-role')?.textContent ?? '').trim(),
      desc: (task.querySelector('.ref-team-plan-task-desc')?.textContent ?? '').trim(),
      criteria: [...task.querySelectorAll('.ref-team-plan-task-criteria li')]
        .map((li) => (li.textContent ?? '').trim())
        .filter(Boolean),
    }));
    return { overview, verdict, tasks };
  })()`).catch(() => null);
}

/** 把计划卡对象格式化为评审可读文本行（角色分工 + 任务标题/描述） */
function formatTeamPlanCard(plan) {
  const lines = [];
  if (!plan) {
    lines.push('（计划卡文本提取失败）');
    return lines;
  }
  if (plan.verdict) {
    lines.push(`计划预检结论：${plan.verdict}`);
  }
  if (plan.overview) {
    lines.push(`计划摘要：${plan.overview}`);
  }
  const tasks = Array.isArray(plan.tasks) ? plan.tasks : [];
  tasks.forEach((task, index) => {
    const role = task.role ? `（角色 ${task.role}）` : '';
    lines.push(`${index + 1}. ${task.name || '未署名专家'}${role}：${task.desc || '（无任务描述）'}`);
    if (Array.isArray(task.criteria) && task.criteria.length > 0) {
      lines.push(`   验收标准：${task.criteria.join('；')}`);
    }
  });
  return lines;
}

/** 组装团队评审转录（计划卡实况 + 执行进度 + 真实会话消息） */
function buildTeamTranscript({ plan, teamSession, messages }) {
  const lines = [`[user] ${TEAM_REQUEST_TEXT}`, '[assistant/计划评审卡] 团队 lead 提交的计划（DOM 实况）：', ...formatTeamPlanCard(plan)];
  if (teamSession) {
    const tasks = Array.isArray(teamSession.tasks) ? teamSession.tasks : [];
    lines.push(`[assistant/执行进度] 阶段=${teamSession.phase ?? 'unknown'}`);
    tasks.forEach((task) => {
      const resultLine = String(task.result ?? '').split('\n')[0].slice(0, 200);
      lines.push(
        `- ${task.expertName ?? task.expertId ?? '专家'}（${task.roleType ?? 'unknown'}）任务=${String(task.description ?? '').slice(0, 200)} 状态=${task.status ?? 'unknown'}${resultLine ? ` 结果=${resultLine}` : ''}`,
      );
    });
  }
  const convo = flattenTranscript(messages);
  if (convo) {
    lines.push('[assistant/真实会话消息压平]', convo);
  }
  return lines.join('\n');
}

/** 取最后一条非空 assistant 文本（本轮团队回复判据） */
function lastNonEmptyAssistant(messages) {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const message = messages[i];
    if (message.role !== 'assistant') {
      continue;
    }
    const text = assistantText(message);
    if (text.trim()) {
      return { message, text };
    }
  }
  return null;
}

/**
 * 轮询等待团队执行收敛（期间同步放行执行期审批门）。
 * 完成信号以团队会话阶段为准：执行期进度只在 teamSession，交付前不会写线程 assistant 消息；
 * 进入 synthesizing/delivering 后再等最终交付消息落库。
 */
async function waitTeamExecutionReply(ctx, timeoutMs) {
  const startedAt = Date.now();
  let messages = [];
  let teamSession = null;
  // 交付阶段等待 assistant 落库的额外窗口
  const DELIVERY_WAIT_MS = 90_000;
  while (Date.now() - startedAt < timeoutMs) {
    // info 执行期仍有工具审批/提问门：不放行会让轮次永久挂起
    await respondPending(ctx.rpc, ctx.thread, 'APPROVE').catch(() => 0);
    const snapshotResp = await ctx.rpc.chat('threads:messages', [ctx.thread]).catch(() => null);
    messages = snapshotResp?.messages ?? (await ctx.messages(ctx.thread).catch(() => []));
    teamSession = snapshotResp?.teamSession ?? teamSession;
    // info 团队会话已取消：如实终止等待，交由断言判失败
    if (teamSession?.phase === 'cancelled') {
      return {
        ok: false,
        reply: '',
        messages,
        teamSession,
        elapsedMs: Date.now() - startedAt,
        reason: '团队会话已取消且无 assistant 回复',
      };
    }
    // info 交付阶段：以 finalSummary 或交付 assistant 消息为完成标志
    const finalSummary = String(teamSession?.finalSummary ?? '').trim();
    const phase = String(teamSession?.phase ?? '');
    if (phase === 'synthesizing' || phase === 'delivering' || finalSummary.length > 0) {
      const deliveryDeadline = Date.now() + DELIVERY_WAIT_MS;
      while (Date.now() < deliveryDeadline) {
        const lateSnapshot = await ctx.rpc.chat('threads:messages', [ctx.thread]).catch(() => null);
        messages = lateSnapshot?.messages ?? messages;
        teamSession = lateSnapshot?.teamSession ?? teamSession;
        const found = lastNonEmptyAssistant(messages);
        const lateSummary = String(teamSession?.finalSummary ?? '').trim();
        if (found && found.text.trim().length > 0) {
          return { ok: true, reply: found.text, messages, teamSession, elapsedMs: Date.now() - startedAt };
        }
        if (lateSummary.length > 0) {
          return { ok: true, reply: lateSummary, messages, teamSession, elapsedMs: Date.now() - startedAt };
        }
        await sleep(2000);
      }
      return {
        ok: false,
        reply: '',
        messages,
        teamSession,
        elapsedMs: Date.now() - startedAt,
        reason: '团队进入交付阶段但未落交付内容',
      };
    }
    await sleep(3000);
  }
  return {
    ok: false,
    reply: '',
    messages,
    teamSession,
    elapsedMs: Date.now() - startedAt,
    reason: `等待 ${Math.round(timeoutMs / 1000)}s 未进入团队交付阶段`,
  };
}

/** 发起 team 模式会话（默认 docs 结构规划；执行收敛用例可传更小的请求） */
async function sendTeamPlanRequest(ctx, text = TEAM_REQUEST_TEXT) {
  // info 真实 UI 前提：先把当前线程的 composer 切到 team，否则团队时间线与计划卡不渲染
  const modeReady = await selectTeamMode(ctx);
  ctx.assertH('H-TEAM-MODE', modeReady === true, `modeReady=${modeReady}`);
  // info team 模式发送：经编排器分流
  const resp = await ctx.send(ctx.thread, {
    text,
    mode: 'team',
  });
  ctx.assertH('H-TEAM-SEND', resp.ok === true, JSON.stringify(resp.error ?? 'ok'));
  return resp;
}

/** W14-C04 team 模式发起 → 团队计划卡出现 */
const c04 = fz('W14-C04', {
  approve: 'APPROVE',
  // info 团队 lead 规划常需 2-6 分钟，用例预算与计划卡等待窗口同步放宽
  timeoutMs: 480_000,
  async run(ctx) {
    // info 计划卡等待期间线程保持挂起属预期，跳过全局空闲巡检
    ctx.skipIdleCheck = true;
    // info 发起团队会话并等待计划卡
    await sendTeamPlanRequest(ctx);
    const card = await waitTeamPlanCard(ctx, 360_000);
    // info 计划卡出现且含角色任务条目
    ctx.assertH('H-TEAM-PLAN-CARD', !!card, card ? `tasks=${card.tasks}` : '窗口内未出现 .ref-team-plan-review 计划卡');
    ctx.assertH('H-TEAM-PLAN-TASKS', !!card && card.tasks >= 1, `tasks=${card?.tasks ?? 0}`);
    // info 抓卡后立即提取计划正文（角色分工 + 任务描述），供评审直接核对
    const plan = card ? await readTeamPlanCard(ctx) : null;
    ctx.evidence.planCard = plan;
    ctx.evidence.planText = formatTeamPlanCard(plan).join('\n');
    const planTasks = Array.isArray(plan?.tasks) ? plan.tasks : [];
    ctx.assertH(
      'H-TEAM-PLAN-TEXT',
      planTasks.length >= 1 && planTasks.some((task) => String(task.desc ?? '').length > 0),
      plan ? `tasks=${planTasks.length} overview=${String(plan.overview ?? '').slice(0, 80)}` : '计划卡文本提取失败',
    );
    // info 清理：中止团队会话避免挂起泄漏（计划卡文本已先落证据）
    await ctx.rpc.chat('chat:abort', [ctx.thread]).catch(() => undefined);
    // info 等取消终态消息落库，转录包含真实会话收尾
    await sleep(1500);
    const messages = await ctx.messages(ctx.thread).catch(() => []);
    // info 评审改走自定义转录：计划卡正文不在聊天消息里，纯文本压平会被取消语淹没
    ctx.judgeThreads = [];
    ctx.assertH(
      'H-MSG-CONSISTENT',
      countUserMessages(messages) === ctx.sentCount,
      `user=${countUserMessages(messages)} expected=${ctx.sentCount}`,
    );
    ctx.addCriteria('R1', '团队计划应体现多人角色分工（不同角色承担不同任务），方案围绕 docs 结构展开');
    // info 用例说明随转录给出：计划卡在审批前抓取，随后为清理中止会话，避免评审把取消提示当作计划本身
    const transcript = `${buildTeamTranscript({ plan, messages })}\n[case] 计划卡在审批前抓取，随后为清理中止团队会话（转录尾部为取消提示）。`;
    return { transcript };
  },
});

/** W14-C05 team 计划审批卡 APPROVE → 计划进入执行 */
const c05 = ex('W14-C05', exemptPair('冒烟场景驱动无自然模糊对照形态'), {
  approve: 'APPROVE',
  // info 团队规划 + 审批修订 + 执行收敛的完整预算（慢模型规划与执行轮可达十分钟以上）
  timeoutMs: 2_100_000,
  async run(ctx) {
    // info 发起团队会话并等待计划卡（执行收敛用小任务请求，避免长任务把预算耗在最后一步）
    await sendTeamPlanRequest(ctx, TEAM_EXEC_REQUEST_TEXT);
    let card = await waitTeamPlanCard(ctx, 360_000);
    ctx.assertH('H-TEAM-PLAN-CARD', !!card, card ? `tasks=${card.tasks}` : '窗口内未出现计划卡');
    // info 批准前先提取计划正文（点击后卡片可能被决策态覆盖）
    let plan = card ? await readTeamPlanCard(ctx) : null;
    ctx.evidence.planCard = plan;
    ctx.evidence.planText = formatTeamPlanCard(plan).join('\n');
    const planTasks = Array.isArray(plan?.tasks) ? plan.tasks : [];
    ctx.assertH(
      'H-TEAM-PLAN-TEXT',
      planTasks.length >= 1 && planTasks.some((task) => String(task.desc ?? '').length > 0),
      plan ? `tasks=${planTasks.length} overview=${String(plan.overview ?? '').slice(0, 80)}` : '计划卡文本提取失败',
    );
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
    // info 预检判定需要澄清时批准按钮禁用：先带反馈驳回触发一次修订，再批准修订后的计划
    if (card && !clicked) {
      const rejected = await ctx.cdp.evalJs(`(() => {
        const ta = document.querySelector('.ref-team-plan-feedback-input');
        if (ta) {
          const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value')?.set;
          setter?.call(ta, '请按现有信息继续推进，无需再补充');
          ta.dispatchEvent(new Event('input', { bubbles: true }));
        }
        const btn = document.querySelector('.ref-team-plan-review .ref-team-plan-btn--ghost');
        if (!btn || btn.disabled) return false;
        btn.scrollIntoView({ block: 'center' });
        btn.click();
        return true;
      })()`).catch(() => false);
      if (rejected) {
        card = await waitTeamPlanCard(ctx, 120_000);
        // info 修订卡内容可能已变化：重新提取计划正文
        plan = card ? await readTeamPlanCard(ctx) : plan;
        ctx.evidence.planCard = plan;
        ctx.evidence.planText = formatTeamPlanCard(plan).join('\n');
        // info 修订后等待新卡批准按钮可用（含修正预检结论的短窗口），再执行批准
        const approveDeadline = Date.now() + 120_000;
        while (Date.now() < approveDeadline && !clicked) {
          clicked = await ctx.cdp.evalJs(`(() => {
            const btn = document.querySelector('.ref-team-plan-review .ref-plan-review-build');
            if (!btn || btn.disabled) return false;
            btn.scrollIntoView({ block: 'center' });
            btn.click();
            return true;
          })()`).catch(() => false);
          if (!clicked) {
            await respondPending(ctx.rpc, ctx.thread, 'APPROVE').catch(() => 0);
            await sleep(2000);
          }
        }
      }
    }
    ctx.assertH('H-APPROVE-CLICKED', clicked === true, `clicked=${clicked}`);
    // info 团队执行阶段以团队会话进入交付阶段为完成标志：执行期进度只在 teamSession，
    // info 单 agent 空闲与线程 assistant 消息都不能代表团队完成
    const exec = await waitTeamExecutionReply(ctx, 1_500_000);
    ctx.assertH(
      'H-EXEC-REPLY',
      exec.ok && exec.reply.trim().length > 0,
      exec.ok ? `reply=${exec.reply.slice(0, 80)}` : `${exec.reason}（等待 ${exec.elapsedMs}ms）`,
    );
    // info 执行痕迹：以团队会话任务终态为准（DOM 任务卡类名与阶段标签不是执行完成的可靠信号）
    const execTasks = Array.isArray(exec.teamSession?.tasks) ? exec.teamSession.tasks : [];
    const progressedTasks = execTasks.filter((task) => {
      const status = String(task.status ?? '');
      return status === 'completed' || status === 'in_progress' || status === 'failed' || status === 'revision';
    });
    ctx.assertH(
      'H-EXEC-PROGRESS',
      progressedTasks.length >= 1,
      `tasks=${execTasks.length} progressed=${progressedTasks.length} phase=${exec.teamSession?.phase ?? 'none'}`,
    );
    // info 执行进度入证据（阶段与各任务终态，评审据此核对执行与计划是否一致）
    ctx.evidence.exec = {
      elapsedMs: exec.elapsedMs,
      phase: exec.teamSession?.phase ?? null,
      reply: exec.reply.slice(0, 2000),
      tasks: execTasks.map((task) => ({
        expert: task.expertName ?? task.expertId ?? '',
        role: task.roleType ?? '',
        status: task.status ?? '',
        result: String(task.result ?? '').split('\n')[0].slice(0, 200),
      })),
    };
    // info 评审改走自定义转录：团队计划/执行进度不在聊天消息里，需与最终回复一并交给评审
    ctx.judgeThreads = [];
    const messages = exec.messages.length > 0 ? exec.messages : await ctx.messages(ctx.thread).catch(() => []);
    ctx.assertH(
      'H-MSG-CONSISTENT',
      countUserMessages(messages) === ctx.sentCount,
      `user=${countUserMessages(messages)} expected=${ctx.sentCount}`,
    );
    ctx.addCriteria('R1', '批准后执行过程应与计划一致（角色按计划分工推进 docs 结构方案）');
    return { transcript: buildTeamTranscript({ plan, teamSession: exec.teamSession, messages }) };
  },
});

/** 波次导出（下半） */
export default {
  wave: 'W14',
  title: '子代理与团队（冒烟级）',
  cases: [c04, c05],
};
