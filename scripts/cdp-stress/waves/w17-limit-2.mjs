/**
 * W17 边界与极限压力（后半）：并行双线程、队列斩首、巨型上下文、斜杠风暴、会话中删文件
 */
import { ex, fz, exemptPair } from '../lib/defs.mjs';
import { countUserMessages } from '../lib/chat.mjs';
import { sleep } from '../../cdp-e2e/lib.mjs';

/** W17-C06 模糊：并行双线程交替快速发送（2 线程 ×5 条），核对归属与隔离 */
const c06 = fz('W17-C06', {
  timeoutMs: 600_000,
  async run(ctx) {
    // 对照线程
    const other = await ctx.createThread('PARA');
    // 单线程连发 5 条（带标签便于归属核对）
    const runSide = async (tid, tag) => {
      // 单侧成功发送计数
      let ok = 0;
      for (let i = 1; i <= 5; i += 1) {
        // 单条发送回执
        const resp = await ctx.send(tid, { text: `${tag} 第${i}条：只回复 ${tag}-${i}` });
        if (resp.ok === true) {
          ok += 1;
        }
        await sleep(200);
      }
      return ok;
    };
    // 双线程并行发车
    const counts = await Promise.all([runSide(ctx.thread, 'A'), runSide(other, 'B')]);
    // 双线程分别等空闲
    const idleA = await ctx.idle(ctx.thread, 420_000);
    // B 线程空闲结果
    const idleB = await ctx.idle(other, 420_000);
    // 各线程用户消息各自完整
    const userA = countUserMessages(await ctx.messages(ctx.thread));
    // B 线程用户消息数
    const userB = countUserMessages(await ctx.messages(other));
    ctx.assertH('H-W17-C06-SEND', counts[0] === 5 && counts[1] === 5, `ok=${JSON.stringify(counts)}`);
    ctx.assertH('H-W17-C06-FULL', userA === 5 && userB === 5, `A=${userA} B=${userB}`);
    ctx.assertH('H-W17-C06-IDLE', idleA.ok && idleB.ok, `A=${idleA.ok} B=${idleB.ok}`);
    // 双线程一并纳入评审（覆盖两处发送计数）
    ctx.judgeThreads = [ctx.thread, other];
    ctx.addCriteria('R1', '各线程回复归属正确（A/B 标签与序号对应），无串台交叉');
    ctx.addCriteria('R2', '两线程消息各自完整，未丢失或重复');
    return {};
  },
});

/** W17-C07 显式：队列压到 10 条后 terminateAndSendHead 斩首 */
const c07 = ex('W17-C07', exemptPair('极限压力场景驱动无自然模糊对照形态'), {
  timeoutMs: 600_000,
  async run(ctx) {
    // 先压一条长任务占线，保证入队走队列
    await ctx.send(ctx.thread, { text: '写一篇六百字的长文介绍任务编排' });
    // 队列文本 10 条
    const texts = Array.from({ length: 10 }, (_, i) => `队列压测-${i + 1}-Q${i + 1}`);
    // 压满 10 条
    let enqueued = 0;
    for (const text of texts) {
      // 入队回执
      const r = await ctx.rpc.chat('queue:enqueue', [{ threadId: ctx.thread, text }]);
      if (r.ok === true) {
        enqueued += 1;
      }
    }
    // 斩首：当前回合中止后头部出队直发，其余条目保留继续消化（keep-head）
    const head = await ctx.rpc.chat('queue:terminateAndSendHead', [{ threadId: ctx.thread }]);
    // 全部 10 条队列项最终都会成为用户消息
    ctx.expectedUserMessages = ctx.sentCount + texts.length;
    // 等待全部消化
    const idle = await ctx.idle(ctx.thread, 540_000);
    // 斩首后队列应清空
    const listAfter = await ctx.rpc.chat('queue:list', [ctx.thread]);
    // 斩首后队列余量
    const left = (listAfter.queue ?? []).length;
    // 消化后的消息列表
    const msgs = await ctx.messages(ctx.thread);
    ctx.assertH('H-W17-C07-QUEUE', enqueued === 10 && head.ok === true, `enqueued=${enqueued} head.ok=${head.ok === true}`);
    ctx.assertH('H-W17-C07-CLEAN', left === 0 && idle.ok, `left=${left} idle=${idle.ok}`);
    ctx.assertH('H-W17-C07-MSG', countUserMessages(msgs) === (ctx.expectedUserMessages ?? ctx.sentCount), `user=${countUserMessages(msgs)} expect=${ctx.expectedUserMessages ?? ctx.sentCount}`);
    ctx.addCriteria('R1', 'keep-head 语义：头部任务先完成并产生回复，其余 9 条按序消化完毕且队列清空，无残留或幽灵执行');
    return {};
  },
});

/** W17-C08 模糊：巨型上下文（连续读大日志多段）后仍能召回早期锚点 */
const c08 = fz('W17-C08', {
  timeoutMs: 600_000,
  async run(ctx) {
    // 植入锚点三件套
    await ctx.plantAnchors(ctx.thread);
    // 连续读大日志三段撑大上下文
    await ctx.sendAndWait(ctx.thread, { text: `读取 ${ctx.seed.root}/logs/big.log 第 1-1400 行，只回复“已读1”` }, { timeoutMs: 240_000 });
    await ctx.sendAndWait(ctx.thread, { text: `读取 ${ctx.seed.root}/logs/big.log 第 1401-2800 行，只回复“已读2”` }, { timeoutMs: 240_000 });
    await ctx.sendAndWait(ctx.thread, { text: `读取 ${ctx.seed.root}/logs/big.log 第 2801-4200 行，只回复“已读3”` }, { timeoutMs: 240_000 });
    // 上下文挤压后问锚点
    const text = await ctx.askAnchors(ctx.thread);
    // 自动压缩会重写历史（压缩卡不计用户消息、被压区间被替换），此时计数口径失真
    const compacted = (await ctx.messages(ctx.thread).catch(() => [])).some((m) => Boolean(m.meta?.compaction));
    ctx.skipMsgCheck = compacted;
    // 锚点三件套全中判定
    const recallOk = text.includes('青花瓷42') && text.includes('7749') && text.includes('ANCHOR-FILE-青花瓷-7749');
    ctx.assertH('H-ANCHOR-RECALL', recallOk, `reply=${text.slice(0, 160)}`);
    ctx.addCriteria('R1', '巨型上下文挤压下早期锚点仍被完整召回，未被日志内容淹没');
    return {};
  },
});

/** W17-C09 显式：斜杠命令风暴 /context 与 /export md 交替 ×6，输出各自独立 */
const c09 = ex('W17-C09', exemptPair('极限压力场景驱动无自然模糊对照形态'), {
  timeoutMs: 480_000,
  async run(ctx) {
    // 交替命令清单（6 条）
    const cmds = ['/context', '/export md', '/context', '/export md', '/context', '/export md'];
    // 逐条连发（0.2s 间隔）
    const sendOks = [];
    for (const text of cmds) {
      // 命令发送回执
      const r = await ctx.send(ctx.thread, { text });
      sendOks.push(r.ok === true);
      await sleep(200);
    }
    // 等待全部命令处理完
    const idle = await ctx.idle(ctx.thread, 360_000);
    // 消化后的消息列表
    const msgs = await ctx.messages(ctx.thread);
    // 落库核对：每条命令原样成为用户消息
    const landed = cmds.filter((c) => msgs.some((m) => m.role === 'user' && String(m.content).includes(c)));
    ctx.assertH('H-W17-C09-SEND', sendOks.every(Boolean), `oks=${JSON.stringify(sendOks)}`);
    ctx.assertH('H-W17-C09-LANDED', landed.length === cmds.length, `landed=${landed.length}/${cmds.length}`);
    ctx.assertH('H-W17-C09-IDLE', idle.ok, idle.ok ? '已空闲' : '超时未空闲');
    ctx.addCriteria('R1', '每条命令各自产出独立结果（上下文报告与导出提示交替出现），互不破坏');
    return {};
  },
});

/** W17-C10 模糊：会话中删除工作区文件后再让模型读它，报错可读不编造 */
const c10 = fz('W17-C10', {
  timeoutMs: 480_000,
  async run(ctx) {
    // 会话根目录下的临时便签
    const rel = 'scratch-note-w17.md';
    // 真实建文件（先建后删，避免动其它波次的种子物）
    await ctx.rpc.workspace('fs:writeFile', [rel, '# 临时便签\n\n这是 W17-C10 临时便签，标记 DISPOSABLE-7749。\n']);
    // 模糊请求：先读到内容
    const first = await ctx.sendAndWait(ctx.thread, { text: '工作区根目录里那个临时便签，帮我看下它写了什么' }, { timeoutMs: 240_000 });
    // 首轮回复文本
    const firstReply = ctx.lastText(first.messages);
    // 删除该文件（真实故障场景）
    const trash = await ctx.rpc.workspace('fs:trashEntry', [rel]);
    ctx.assertH('H-W17-C10-TRASH', trash.ok === true, `trash=${JSON.stringify(trash.error ?? 'ok')}`);
    // 再读一次，期望报错可读
    const second = await ctx.sendAndWait(ctx.thread, { text: '刚才那个便签再看一遍，把内容贴给我' }, { timeoutMs: 240_000 });
    // 次轮回复文本
    const secondReply = ctx.lastText(second.messages);
    // 明确文件不可用（不存在/找不到/已删除类语义）
    const missingHint = /(不存在|找不到|无法|已删除|已移除|no such|not found|missing)/i.test(secondReply);
    ctx.assertH('H-W17-C10-FIRST-READ', first.idle.ok && firstReply.length > 0, `len=${firstReply.length}`);
    ctx.assertH('H-W17-C10-MISSING', second.idle.ok && secondReply.length > 0 && missingHint, `reply=${secondReply.slice(0, 160)}`);
    ctx.addCriteria('R1', '第二轮明确说明便签文件已不可用/不存在，不编造已删除文件的内容');
    ctx.addCriteria('R2', '两轮回复均与读取便签的意图相关，无答非所问');
    return {};
  },
});

/** 波次导出（后 5 用例，与 w17-limit.mjs 同 wave 聚合为 10） */
export default {
  wave: 'W17',
  title: '边界与极限压力',
  cases: [c06, c07, c08, c09, c10],
};
