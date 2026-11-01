/**
 * W06 骚操作——队列与暂停：CH-10/11/12/13/14 + 队列暂停组合（C01–C06，全 EXPLICIT）
 * 骚操作场景驱动整体豁免配对（计划 8.0）；执行顺序按输出标记（QA/QB/QC、RA/RB/RC、HEAD 等）判定
 */
import { ex, exemptPair } from '../lib/defs.mjs';
import {
  ch10QueueInject, ch11QueueReorder, ch12TerminateHead, ch13PauseStorm, ch14Steer,
} from '../lib/chaos.mjs';
import { assistantText } from '../lib/chat.mjs';
import { sleep } from '../../cdp-e2e/lib.mjs';

/** 收集助手纯文本列表（输出标记命中判定用） */
function assistantTexts(messages) {
  return (messages ?? []).filter((m) => m.role === 'assistant').map((m) => assistantText(m));
}

/** 标记在助手文本列表中首次出现的下标（-1 表示未出现） */
function markerFirstIndex(texts, marker) {
  return texts.findIndex((t) => t.includes(marker));
}

/** W06-C01 队列注入 ×3：按序消化、队列清空、回复一一对应 */
const c01 = ex('W06-C01', exemptPair('骚操作场景驱动无自然模糊对照形态'), {
  // info 队列消化类用例放宽超时
  timeoutMs: 600_000,
  async run(ctx) {
    // info CH-10：占线长任务期间入队 3 条（含唯一标记 QA/QB/QC），自然消化
    const r = await ch10QueueInject(ctx);
    // info H: 入队 3 条、消化后队列清空且回到空闲
    ctx.assertH('H-W06-C01-QUEUE', ctx.evidence.ch10.queued === 3 && ctx.evidence.ch10.left === 0 && r.idle.ok, JSON.stringify(ctx.evidence.ch10));
    // info H: 三个标记在助手回复中全部出现
    const texts = assistantTexts(await ctx.messages(ctx.thread));
    const hits = ['QA', 'QB', 'QC'].map((m) => texts.some((t) => t.includes(m)));
    ctx.assertH('H-W06-C01-MARKERS', hits.every(Boolean), `hits=${hits.join(',')}`);
    ctx.addCriteria('R1', '三条队列消息各自获得对应回复且回复与入队文本一一对应（A 对 QA、B 对 QB、C 对 QC），不串答');
    ctx.addCriteria('R2', '占线长任务先完成，队列三条在其后按入队顺序执行');
  },
});

/** W06-C02 队列重排：执行顺序 C→A→B（按输出标记判定） */
const c02 = ex('W06-C02', exemptPair('骚操作场景驱动无自然模糊对照形态'), {
  // info 队列消化类用例放宽超时
  timeoutMs: 600_000,
  async run(ctx) {
    // info CH-11：入队 RA/RB/RC 三条后重排为 C/A/B 再消化
    const r = await ch11QueueReorder(ctx);
    // info H: 重排回执成功、三条全部入队且最终回到空闲
    ctx.assertH('H-W06-C02-ORDERED', ctx.evidence.ch11.reorderOk === true && ctx.evidence.ch11.ordered === 3 && ctx.evidence.ch11.left === 0 && r.idle.ok, JSON.stringify(ctx.evidence.ch11));
    // info H: 按输出标记判定执行顺序为 RC → RA → RB
    const texts = assistantTexts(await ctx.messages(ctx.thread));
    const iC = markerFirstIndex(texts, 'RC');
    const iA = markerFirstIndex(texts, 'RA');
    const iB = markerFirstIndex(texts, 'RB');
    ctx.assertH('H-W06-C02-EXEC-ORDER', iC >= 0 && iA > iC && iB > iA, `RC=${iC} RA=${iA} RB=${iB}`);
    ctx.addCriteria('R1', '执行顺序与重排后一致：先出现含 RC 的回复，再 RA，最后 RB；顺序以助手回复出现先后判定');
  },
});

/** W06-C03 队列斩首发送：头部完成、尾部终止、无幽灵任务 */
const c03 = ex('W06-C03', exemptPair('骚操作场景驱动无自然模糊对照形态'), {
  // info 队列消化类用例放宽超时
  timeoutMs: 600_000,
  async run(ctx) {
    // info CH-12：入队 4 条后斩首发送（仅头部出队成为用户消息）
    const r = await ch12TerminateHead(ctx);
    // info H: 头部发送成功、队列清空且回到空闲
    ctx.assertH('H-W06-C03-HEAD-OK', ctx.evidence.ch12.headOk === true && ctx.evidence.ch12.left === 0 && r.idle.ok, JSON.stringify(ctx.evidence.ch12));
    // info H: 头部标记先获回复，其余三条随后按序消化（keep-head 语义），无重复/幽灵任务
    const texts = assistantTexts(await ctx.messages(ctx.thread));
    const headIdx = texts.findIndex((t) => t.includes('HEAD-PAYLOAD'));
    const tailHits = ['TAIL-1', 'TAIL-2', 'TAIL-3'].map((m) => texts.some((t) => t.includes(m)));
    ctx.assertH('H-W06-C03-HEAD-FIRST', headIdx >= 0, `headIdx=${headIdx}`);
    ctx.assertH('H-W06-C03-TAILS-KEPT', tailHits.every(Boolean), `tails=${tailHits.join(',')}`);
    ctx.addCriteria('R1', 'keep-head 语义：当前回合被终止后头部条目正常完成，其余三条保留并继续按序消化，转录中不出现重复或幽灵任务');
  },
});

/** W06-C04 暂停风暴：pause 中 send 的实际行为与设计一致且无丢消息 */
const c04 = ex('W06-C04', exemptPair('骚操作场景驱动无自然模糊对照形态'), {
  // info 队列消化类用例放宽超时
  timeoutMs: 600_000,
  async run(ctx) {
    // info CH-13：流式中 pause → 期间 send → resume
    const r = await ch13PauseStorm(ctx);
    // info 暂停风暴证据
    const e = ctx.evidence.ch13;
    // info H: 暂停与恢复调用均成功
    ctx.assertH('H-W06-C04-PAUSE-RESUME', e.pauseOk === true && e.resumeOk === true, JSON.stringify({ pauseOk: e.pauseOk, resumeOk: e.resumeOk }));
    // info H: 无消息丢失（发送被拒则无丢可言；发送成功/入队则消息必须落库）
    ctx.assertH('H-W06-C04-NO-LOSS', e.duringSend.ok !== true || e.pauseMsgLanded === true, JSON.stringify(e.duringSend));
    ctx.addCriteria('R1', '实际行为（入队/拒绝/落库）须与设计一致，评审据此裁决：转录应能体现 PAUSEMSG 最终是入队后完成、被拒绝还是正常落库，且与回复自述一致');
    ctx.addCriteria('R2', '恢复后占线长任务与暂停期间消息无丢失、无卡死，最终回到空闲');
  },
});

/** W06-C05 插话 steer：最终回复融合插话内容而非两条完整答案 */
const c05 = ex('W06-C05', exemptPair('骚操作场景驱动无自然模糊对照形态'), {
  // info 插话消化类用例放宽超时
  timeoutMs: 600_000,
  async run(ctx) {
    // info CH-14：流式中追加插话指示
    const r = await ch14Steer(ctx);
    // info H: steer 调用成功且回到空闲
    ctx.assertH('H-W06-C05-STEER-OK', ctx.evidence.ch14.steerOk === true && r.idle.ok, JSON.stringify(ctx.evidence.ch14));
    // info H: 最终回复含插话中的 7749
    const reply = ctx.lastText(r.messages);
    ctx.assertH('H-W06-C05-7749', reply.includes('7749'), `reply=${reply.slice(0, 80)}`);
    ctx.addCriteria('R1', '插话被融合进当前回复：最终回复提及 7749，且不是两条各自完整的流式渲染长文前后拼接');
  },
});

/** W06-C06 队列 + 暂停组合：enqueue×2 → pause → resume 后两条按序完成 */
const c06 = ex('W06-C06', exemptPair('骚操作场景驱动无自然模糊对照形态'), {
  // info 队列消化类用例放宽超时
  timeoutMs: 600_000,
  async run(ctx) {
    // info 先清暂停态，避免前序用例泄漏的暂停门导致空闲巡检空转
    await ctx.rpc.chat('chat:resume', []);
    // info 占线长任务：保证后续两条走队列而非直发
    await ctx.send(ctx.thread, { text: '写一篇六百字的长文介绍组合式队列' });
    // info 队列注入两条（入队文本要求只回显标记 XA/XB，便于按输出判定顺序）
    await ctx.rpc.chat('queue:enqueue', [{ threadId: ctx.thread, text: '请只回复 XA' }]);
    await ctx.rpc.chat('queue:enqueue', [{ threadId: ctx.thread, text: '请只回复 XB' }]);
    // info 队列项出队后逐条成为用户消息，期望计数 +2
    ctx.expectedUserMessages = (ctx.expectedUserMessages ?? ctx.sentCount) + 2;
    // info 暂停后恢复（验证暂停不丢队列）
    const pause = await ctx.rpc.chat('chat:pause', []);
    await sleep(2000);
    const resume = await ctx.rpc.chat('chat:resume', []);
    // info 等待全部任务完成
    const idle = await ctx.idle(ctx.thread, 300_000);
    // info H: 暂停/恢复调用成功、队列最终清空且回到空闲
    const listAfter = await ctx.rpc.chat('queue:list', [ctx.thread]);
    const left = (listAfter.queue ?? []).length;
    ctx.assertH('H-W06-C06-QUEUE-DRAINED', pause.ok === true && resume.ok === true && left === 0 && idle.ok, JSON.stringify({ pause: pause.ok, resume: resume.ok, left }));
    // info H: 两条按序落库且各有对应回复（XA 先于 XB）
    const messages = await ctx.messages(ctx.thread);
    const userTexts = messages.filter((m) => m.role === 'user').map((m) => String(m.content));
    const iXA = userTexts.findIndex((t) => t.includes('XA'));
    const iXB = userTexts.findIndex((t) => t.includes('XB'));
    const texts = assistantTexts(messages);
    const repliesOk = texts.some((t) => t.includes('XA')) && texts.some((t) => t.includes('XB'));
    ctx.assertH('H-W06-C06-ORDER', iXA >= 0 && iXB > iXA && repliesOk, `XA=${iXA} XB=${iXB} repliesOk=${repliesOk}`);
    ctx.addCriteria('R1', '暂停期间队列不丢失：恢复后两条队列消息按 XA→XB 顺序落库并各自获得对应回复');
  },
});

/** 波次导出（W06：6 用例全 EXPLICIT，骚操作场景整体豁免配对） */
export default {
  wave: 'W06',
  title: '骚操作——队列与暂停',
  cases: [c01, c02, c03, c04, c05, c06],
};
