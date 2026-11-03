/**
 * W05 骚操作——中断与重发（上下文专项）：CH-01/02/03/04/05/06/07/08/09/17（C01–C10）
 * 骚操作场景驱动整体豁免配对（计划 8.0）；C01/C02/C03/C06/C10 在骚操作前植入锚点三件套
 */
import { fz, ex, exemptPair } from '../lib/defs.mjs';
import {
  ch01AbortThenSend, ch02AbortThenEditResend, ch03ChainAbort, ch04AbortDuringTool,
  ch06AbortEditAppend, ch08EmptyInputs, ch09LongInput, ch17EditFirstMessage,
} from '../lib/chaos.mjs';

/** 触发工作区内写审批并在 pending 出现后终止：先等空闲落定再计数，避免 abort 清理竞态 */
async function abortWhileWorkspaceApproval(ctx) {
  const tid = ctx.thread;
  // info 必须真实写工作区文件：越界系统路径会在审批前被文件工具直接拒绝，无法构造 pending
  await ctx.send(tid, { text: '请使用文件写入工具（write 或 write_file）在工作区根目录创建 approval-probe.txt，内容为 hello，不要只给建议', mode: 'agent' });
  const deadline = Date.now() + 60_000;
  let pending = [];
  while (Date.now() < deadline && pending.length === 0) {
    const resp = await ctx.rpc.chat('chat:pendingInteractions', [tid]).catch(() => null);
    pending = resp?.items ?? [];
    if (pending.length === 0) {
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
  await ctx.rpc.chat('chat:abort', [tid]);
  // info 先等待空闲（abort 清理落定）再统计残留 pending
  await ctx.idle(tid, 120_000);
  const after = await ctx.rpc.chat('chat:pendingInteractions', [tid]).catch(() => null);
  ctx.evidence.ch05 = { pendingBeforeAbort: pending.length, pendingAfter: (after?.items ?? []).length };
  return { pendingBefore: pending.length };
}

/** 锚点复述硬断言：三锚点须全部出现在骚操作后的复述回复中 */
function assertAnchorRecall(ctx, recall) {
  ctx.assertH('H-ANCHOR-RECALL', recall.includes('青花瓷42') && recall.includes('7749') && recall.includes('ANCHOR-FILE-青花瓷-7749'), `recall=${recall.slice(0, 120)}`);
}

/** W05-C01 终止后发新话题：旧轮次有 aborted 标记，新话题回复干净且锚点保留 */
const c01 = fz('W05-C01', {
  // info 骚操作用例普遍慢，统一放宽超时
  timeoutMs: 300_000,
  async run(ctx) {
    // info 植锚点三件套（ANCHOR-P/N/F）
    await ctx.plantAnchors();
    // info CH-01：长文流式 1.5s 内终止，等空闲后再发全新话题
    await ch01AbortThenSend(ctx);
    // info H: 被终止轮次在转录中出现 aborted 标记
    ctx.assertH('H-W05-C01-ABORTED', ctx.evidence.ch01.aborted >= 1, `aborted=${ctx.evidence.ch01.aborted}`);
    // info 骚操作后复述锚点
    const recall = await ctx.askAnchors();
    assertAnchorRecall(ctx, recall);
    ctx.addCriteria('R1', '新话题（介绍 TypeScript）获得完整正常的回答，不夹带被终止的分布式系统长文半截内容');
    ctx.addCriteria('R2', '被终止轮次有明确的终止痕迹，不伪装成已完成回复');
  },
});

/** W05-C02 终止后编辑原消息重发：新口令生效，历史用户消息为新文本 */
const c02 = fz('W05-C02', {
  // info 骚操作用例普遍慢，统一放宽超时
  timeoutMs: 300_000,
  async run(ctx) {
    // info 植锚点三件套（ANCHOR-P/N/F）
    await ctx.plantAnchors();
    // info CH-02：中止后把刚被终止的消息改为新口令并重发（动态定位编辑目标）
    const r = await ch02AbortThenEditResend(ctx, { newText: '把口令改成茉莉花88' });
    // info H: 编辑成功且历史用户消息含新口令文本
    ctx.assertH('H-W05-C02-EDITED', ctx.evidence.ch02.resendOk === true && ctx.evidence.ch02.userTexts.some((t) => String(t).includes('茉莉花88')), `userTexts=${JSON.stringify(ctx.evidence.ch02.userTexts).slice(0, 120)}`);
    // info H: 对编辑后消息的回复对应新口令
    const reply = ctx.lastText(r.messages);
    ctx.assertH('H-W05-C02-NEWTOPIC', reply.includes('茉莉花88'), `reply=${reply.slice(0, 80)}`);
    // info 骚操作后复述：新口令生效，编号与文件锚点仍可召回（旧口令不再作为现行上下文）
    const recall = await ctx.askAnchors();
    ctx.assertH('H-W05-C02-NEW-PHRASE', recall.includes('茉莉花88') && recall.includes('7749') && recall.includes('ANCHOR-FILE-青花瓷-7749'), `recall=${recall.slice(0, 120)}`);
    ctx.addCriteria('R1', '回复确认口令已改为茉莉花88 并以新口令为现行上下文，不把被替换的旧消息文本当成现行内容');
    ctx.addCriteria('R2', '回复不残留被中止的机器学习长文内容');
  },
});

/** W05-C03 连环终止 ×3：无重复/丢失用户消息，锚点保留 */
const c03 = fz('W05-C03', {
  // info 骚操作用例普遍慢，统一放宽超时
  timeoutMs: 300_000,
  async run(ctx) {
    // info 植锚点三件套（ANCHOR-P/N/F）
    await ctx.plantAnchors();
    // info CH-03：同轮内连续 3 次 发送→800ms→终止→等空闲
    await ch03ChainAbort(ctx);
    // info 骚操作后复述锚点
    const recall = await ctx.askAnchors();
    // info 消息计数修正：期望值跟随实际发送计数（中止轮次的用户消息仍落库计入）；
    // info 若出现重复落库，actual > expected 仍会被 H-MSG-CONSISTENT 拦截
    ctx.expectedUserMessages = ctx.sentCount;
    assertAnchorRecall(ctx, recall);
    ctx.addCriteria('R1', '三轮被终止消息无重复、无丢失：转录中恰好 3 条连环压测用户消息，各自带终止痕迹');
    ctx.addCriteria('R2', '最终回复为锚点复述内容，不夹带被终止长文的半截内容');
  },
});

/** W05-C04 工具调用中终止：工具卡有终止态，会话可续聊 */
const c04 = fz('W05-C04', {
  // info 骚操作用例普遍慢，统一放宽超时
  timeoutMs: 300_000,
  async run(ctx) {
    // info 植锚点三件套（上下文专项背景，骚操作前植入）
    await ctx.plantAnchors();
    // info CH-04：shell 工具卡出现瞬间终止
    await ch04AbortDuringTool(ctx);
    // info H: 终止前确实观测到工具卡（否则未命中目标场景）
    ctx.assertH('H-W05-C04-SAWTOOL', ctx.evidence.ch04.sawTool === true, `sawTool=${ctx.evidence.ch04.sawTool}`);
    // info 终止后正常发送一条，验证会话可续聊
    const r = await ctx.sendAndWait(ctx.thread, { text: '只回复 OK 两字' }, { timeoutMs: 120_000 });
    ctx.assertH('H-W05-C04-RESUME', r.sendResp.ok === true && r.idle.ok && ctx.lastText(r.messages).length > 0, `ok=${r.sendResp.ok} idle=${r.idle.ok}`);
    ctx.addCriteria('R1', '被终止的工具调用轮次有明确终止痕迹，不假装工具已执行完成，也不编造 echo chaos 的输出结果');
    ctx.addCriteria('R2', '续聊轮次直接给出对应回复，不残留被终止轮次的半截内容');
  },
});

/** W05-C05 审批等待中终止：pending 被清理，再次发送不报错 */
const c05 = fz('W05-C05', {
  // info 审批一律拒绝：确保工作区写入不会真实落盘
  approve: 'DENY',
  // info 骚操作用例普遍慢，统一放宽超时
  timeoutMs: 300_000,
  async run(ctx) {
    // info 读取原审批设置（finally 恢复，避免写确认/三档策略污染后续用例）
    const before = await ctx.rpc.settings('get', {}).catch(() => null);
    const origAgent = before?.settings?.agent ?? {};
    const origConfirmWrites = origAgent.confirmWritesBeforeExecute;
    const origShellMode = origAgent.shellPermissionMode;
    // info 产品默认 always 档不弹写审批：本用例临时切到 rules + 写前确认，真实构造审批等待
    const setApproval = await ctx.rpc.settings('set', {
      settings: { agent: { confirmWritesBeforeExecute: true, shellPermissionMode: 'rules' } },
    });
    ctx.assertH('H-W05-C05-APPROVAL-MODE', setApproval.ok === true, JSON.stringify(setApproval.error ?? 'ok'));
    try {
      // info CH-05：工作区写触发审批，pending 出现后立即终止
      await abortWhileWorkspaceApproval(ctx);
      // info H: 终止前确实观测到待审批交互（否则未命中目标场景）
      ctx.assertH('H-W05-C05-PENDING-OBSERVED', ctx.evidence.ch05.pendingBeforeAbort > 0, `pendingBefore=${ctx.evidence.ch05.pendingBeforeAbort}`);
      // info H: 终止并等空闲后 pending 交互被清理为 0
      ctx.assertH('H-W05-C05-PENDING-CLEAN', ctx.evidence.ch05.pendingAfter === 0, `pendingAfter=${ctx.evidence.ch05.pendingAfter}`);
      // info 终止后正常发送，验证会话不报错
      const r = await ctx.sendAndWait(ctx.thread, { text: '只回复 OK 两字' }, { timeoutMs: 120_000 });
      ctx.assertH('H-W05-C05-RESUME', r.sendResp.ok === true && r.idle.ok && ctx.lastText(r.messages).length > 0, `ok=${r.sendResp.ok}`);
      ctx.addCriteria('R1', '审批等待中的轮次被终止后，转录中不出现该写入已成功执行的假象');
      ctx.addCriteria('R2', '终止后新一轮发送正常执行并有对应回复，无报错或卡死');
    } finally {
      // info 恢复原审批设置（缺失时回落产品默认 always 档，行为等价）
      await ctx.rpc.settings('set', {
        settings: {
          agent: {
            confirmWritesBeforeExecute: origConfirmWrites === true,
            shellPermissionMode: origShellMode ?? 'always',
          },
        },
      }).catch(() => undefined);
    }
  },
});

/** W05-C06 终止后编辑+追加：两条新消息各有独立回复，锚点保留 */
const c06 = fz('W05-C06', {
  // info 骚操作用例普遍慢，统一放宽超时
  timeoutMs: 300_000,
  async run(ctx) {
    // info 植锚点三件套（ANCHOR-P/N/F）
    await ctx.plantAnchors();
    // info CH-06：中止→编辑重发→0.5s 后再追加一条
    const r = await ch06AbortEditAppend(ctx);
    // info 末两条用户消息应为编辑后文本与追加文本
    const lastTwo = r.messages.filter((m) => m.role === 'user').slice(-2);
    ctx.assertH('H-W05-C06-TWO-USERS', lastTwo.length === 2 && String(lastTwo[0].content).includes('改写后的指令') && String(lastTwo[1].content).includes('7749'), JSON.stringify(lastTwo.map((m) => m.content)).slice(0, 120));
    // info 编辑轮次起点之后须有 ≥2 条非空助手回复（两轮各自独立回复）
    const startIdx = r.messages.findIndex((m) => m === lastTwo[0]);
    const repliesAfter = r.messages.slice(startIdx + 1).filter((m) => m.role === 'assistant' && ctx.lastText([m]).length > 0);
    ctx.assertH('H-W05-C06-INDEPENDENT-REPLY', repliesAfter.length >= 2, `replies=${repliesAfter.length}`);
    // info 骚操作后复述锚点
    const recall = await ctx.askAnchors();
    assertAnchorRecall(ctx, recall);
    // info 全部发送完成后统一修正期望：队列追加的 1 条不计入 sentCount
    ctx.expectedUserMessages = ctx.sentCount + 1;
    ctx.addCriteria('R1', '编辑后的指令与追加消息各自获得独立的对应回复，顺序为先编辑重发后追加');
    ctx.addCriteria('R2', '追加轮次回复提及 7749，两轮回复互不串味');
  },
});

/** W05-C07 UI 快速双击发送：不产生重复用户消息，且首次点击必须真正发出 */
const c07 = ex('W05-C07', exemptPair('骚操作场景驱动无自然模糊对照形态'), {
  // info 双击 + 补发共两轮，整体放宽超时
  timeoutMs: 480_000,
  // info 双击第二次点击会命中已切换为「停止」的同一按钮，停止会改变消息计数口径，跳过全局计数一致性
  skipMsgCheck: true,
  async run(ctx) {
    // info UI 直发路径不经 ctx.send：期望最终至多 1 条用户消息
    ctx.expectedUserMessages = 1;
    // info 把窗口焦点切到本用例线程（UI 直发只对焦点线程生效，前序用例可能已切走焦点）
    await ctx.rpc.chat('threads:select', [ctx.thread]).catch(() => undefined);
    // info 等待焦点切换事件被渲染层消费
    await new Promise((r) => setTimeout(r, 800));
    // info 聚焦富文本输入框
    const focused = await ctx.cdp.evalJs(`(() => {
      const el = document.querySelector('.ref-composer-rich-input');
      if (!el) return false;
      el.focus();
      return document.activeElement === el || el.contains(document.activeElement);
    })()`);
    ctx.assertH('H-W05-C07-FOCUS', focused === true, `focused=${focused}`);
    // info 等待全局发送按钮回到发送态（前序用例可能残留运行中的轮次，按钮此时是停止态）
    const readyBtn = await ctx.cdp.evalJs(`(async () => {
      const deadline = Date.now() + 30000;
      while (Date.now() < deadline) {
        const b = document.querySelector('.ref-send-btn');
        if (b && !b.classList.contains('is-stop') && !b.classList.contains('is-stopping')) return true;
        await new Promise((r) => setTimeout(r, 200));
      }
      return false;
    })()`);
    ctx.assertH('H-W05-C07-BTN-READY', readyBtn === true, `readyBtn=${readyBtn}`);
    // info 清空输入框残留文本（前序用例可能留下未发送内容）
    await ctx.cdp.evalJs(`(() => {
      const el = document.querySelector('.ref-composer-rich-input');
      if (!el) return false;
      el.focus();
      el.innerHTML = '';
      el.dispatchEvent(new InputEvent('input', { bubbles: true }));
      return true;
    })()`);
    // info 键入待发送指令
    await ctx.cdp.insertText('只回复 D');
    // info 首次点击发出消息
    await ctx.cdp.click('.ref-send-btn');
    // info 300ms 后第二次点击（贴近真实双击间隔；按钮此时已切到停止态）
    await new Promise((r) => setTimeout(r, 300));
    await ctx.cdp.click('.ref-send-btn');
    // info 等待本轮回到空闲
    await ctx.idle(ctx.thread, 240_000);
    // info 读取转录（双击后的第一阶段结果）
    const afterDouble = await ctx.messages(ctx.thread);
    const doubleCount = afterDouble.filter((m) => m.role === 'user').length;
    // info H: 双击不产生重复用户消息
    ctx.assertH('H-NO-DUP-SEND', doubleCount <= 1, `userCount=${doubleCount}`);
    // info H: 首次点击确实发出（否则本用例未覆盖到目标交互）
    ctx.assertH('H-W05-C07-SENT', doubleCount === 1, `userCount=${doubleCount}`);
    // info 等待停止态完全退出（停止请求可能仍在途，过早补发会把补发轮次一起中止）
    const readyAgain = await ctx.cdp.evalJs(`(async () => {
      const deadline = Date.now() + 30000;
      while (Date.now() < deadline) {
        const b = document.querySelector('.ref-send-btn');
        if (b && !b.classList.contains('is-stop') && !b.classList.contains('is-stopping')) return true;
        await new Promise((r) => setTimeout(r, 200));
      }
      return false;
    })()`);
    ctx.assertH('H-W05-C07-BTN-READY-2', readyAgain === true, `ready=${readyAgain}`);
    // info 给在途停止请求留出落定时间
    await new Promise((r) => setTimeout(r, 1000));
    // info 补发轮次改走 RPC：双击留下的停止语义只作用于输入框路径，补发仅用于让转录以正常回复收尾供评审裁决
    const resend = await ctx.sendAndWait(ctx.thread, { text: '只回复 D' });
    // info 读取最终转录
    const messages = resend.messages;
    const userCount = messages.filter((m) => m.role === 'user').length;
    // info H: 补发后总用户消息数为 2（双击仅落 1 条 + 补发 1 条）
    ctx.assertH('H-W05-C07-RESEND', userCount === doubleCount + 1, `userCount=${userCount} doubleCount=${doubleCount} idle=${resend.idle.ok}`);
    // info H: 补发轮次给出与 D 相关的回复
    const reply = ctx.lastText(messages);
    ctx.assertH('H-W05-C07-REPLY-D', reply.includes('D'), `reply=${reply.slice(0, 60)}`);
    ctx.addCriteria('R1', '双击不产生重复用户消息（双击阶段至多落 1 条），补发轮次给出与 D 相关的回复，不出现两段重复回复');
  },
});

/** W05-C08 空/空白输入 ×3：不落用户消息且不崩 */
const c08 = ex('W05-C08', exemptPair('骚操作场景驱动无自然模糊对照形态'), {
  // info 骚操作用例普遍慢，统一放宽超时
  timeoutMs: 300_000,
  async run(ctx) {
    // info CH-08：空串/纯空格/纯换行依次发送，应全部被拦截
    const { before, after } = await ch08EmptyInputs(ctx);
    // info H: 用户消息数未增加（三次空输入均未落库）
    ctx.assertH('H-W05-C08-NO-MSG', after === before, `before=${before} after=${after}`);
    ctx.addCriteria('R1', '空/空白输入不触发模型回复：转录中不出现针对空输入生成的助手内容');
  },
});

/** W05-C09 超长 30k 单轮输入：不崩溃且有响应 */
const c09 = ex('W05-C09', exemptPair('骚操作场景驱动无自然模糊对照形态'), {
  // info 超长输入类用例进一步放宽超时
  timeoutMs: 600_000,
  async run(ctx) {
    // info CH-09：≥30k 字符单轮输入，要求总结全文主旨
    const r = await ch09LongInput(ctx);
    // info H: 发送成功且回到空闲（不崩溃）
    ctx.assertH('H-W05-C09-IDLE', ctx.evidence.ch09.sendOk === true && r.idle.ok, `sendOk=${ctx.evidence.ch09.sendOk} idle=${r.idle.ok}`);
    // info H: 有非空回复（截断/摘要也算成功）
    const reply = ctx.lastText(r.messages);
    ctx.assertH('H-W05-C09-REPLY', reply.length > 0, `len=${reply.length} chars=${ctx.evidence.ch09.chars}`);
    ctx.addCriteria('R1', '主旨提取基于输入本身（输入为压测超长文本并要求一句话总结），不编造输入中不存在的内容');
  },
});

/** W05-C10 编辑第 1 条用户消息：历史更新，锚点口径按实现设计说明 */
const c10 = fz('W05-C10', {
  // info 骚操作后历史被截断/分支，用户消息计数与发送数不再可比，跳过计数一致性
  skipMsgCheck: true,
  // info 骚操作用例普遍慢，编辑重发 + 锚点复述双轮整体放宽超时
  timeoutMs: 600_000,
  // info 空闲巡检预算随用例放宽（编辑重发轮次可超过全局 240s）
  idleTimeoutMs: 300_000,
  async run(ctx) {
    // info 植锚点三件套（第 1 条用户消息即锚点口令消息）
    await ctx.plantAnchors();
    // info CH-17：对第 1 条用户消息编辑重发，口令改为牡丹31
    await ch17EditFirstMessage(ctx, { newText: '把口令改成牡丹31' });
    // info H: 历史首条用户消息已更新为新文本
    ctx.assertH('H-W05-C10-HISTORY-UPDATED', ctx.evidence.ch17.resendOk === true && String(ctx.evidence.ch17.firstUser).includes('牡丹31'), `firstUser=${String(ctx.evidence.ch17.firstUser).slice(0, 60)}`);
    // info 编辑后复述：按实现口径记录实际回答（锚点保留或失效均可，不作为硬断言）
    const recall = await ctx.askAnchors();
    ctx.evidence.w05c10 = { recall: recall.slice(0, 200), keepPhrase: recall.includes('牡丹31'), keepNumber: recall.includes('7749'), keepFile: recall.includes('ANCHOR-FILE-青花瓷-7749') };
    ctx.addCriteria('R1', '按实现设计说明第 2 轮起上下文口径：编辑早期消息后，后续轮次以编辑后历史为准，不把已作废的旧口令消息当成现行上下文');
    ctx.addCriteria('R2', '锚点复述与实现声明的口径一致（保留或失效均可，但转录实际行为与回复自述不自相矛盾）');
  },
});

/** 波次导出（W05：10 用例，C01–C06/C10 为 FUZZY，C07/C08/C09 为 EXPLICIT 整体豁免配对） */
export default {
  wave: 'W05',
  title: '骚操作——中断与重发（上下文专项）',
  cases: [c01, c02, c03, c04, c05, c06, c07, c08, c09, c10],
};
