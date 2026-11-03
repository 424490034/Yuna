/**
 * W17 边界与极限压力（后半）：并行双线程、队列斩首、巨型上下文、斜杠风暴、会话中删文件
 */
import { ex, fz, exemptPair } from '../lib/defs.mjs';
import { countUserMessages, assistantText } from '../lib/chat.mjs';
import { sleep } from '../../cdp-e2e/lib.mjs';

/** 队列排空轮询间隔（毫秒） */
const QUEUE_DRAIN_POLL_MS = 2_000;

/**
 * 等待线程排队项全部派发且回合收敛。
 * 仅看回合空闲会在「上一轮已收尾、下一轮尚未派发」的间隙误判空闲，必须同时盯队列余量。
 * @param {object} ctx 用例上下文
 * @param {string} threadId 目标线程
 * @param {number} timeoutMs 总预算
 * @returns {Promise<{ ok: boolean, left: number, idle: object }>}
 */
async function waitThreadDrained(ctx, threadId, timeoutMs) {
  // 等待截止时刻
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    // 当前待发队列快照
    const snapshot = await ctx.rpc.chat('queue:list', [threadId]).catch(() => null);
    // 快照不可用时下一拍重试（不把未知当空）
    if (!snapshot || snapshot.ok !== true) {
      await sleep(QUEUE_DRAIN_POLL_MS);
      continue;
    }
    // 队列余量
    const left = (snapshot.queue ?? []).length;
    if (left > 0) {
      await sleep(QUEUE_DRAIN_POLL_MS);
      continue;
    }
    // info 队列已空：最后一轮可能刚派发，等回合收敛后再复核队列
    const idle = await ctx.idle(threadId, Math.max(30_000, Math.min(240_000, deadline - Date.now())));
    // 收敛后复读队列（防御排空间隙误判）
    const again = await ctx.rpc.chat('queue:list', [threadId]).catch(() => null);
    if (idle.ok && again?.ok === true && (again.queue ?? []).length === 0) {
      return { ok: true, left: 0, idle };
    }
  }
  // 超时：带出终态队列余量与空闲判定
  const snapshot = await ctx.rpc.chat('queue:list', [threadId]).catch(() => null);
  const idle = await ctx.idle(threadId, 30_000);
  return { ok: false, left: (snapshot?.queue ?? []).length, idle };
}

/**
 * 解出助手消息中的工具卡（非结构化消息返回空数组）
 * @param {object|null} message 助手消息
 * @returns {Array<object>} 工具卡列表
 */
function toolPartsOf(message) {
  if (!message) {
    return [];
  }
  // 消息原始载荷
  const raw = typeof message.content === 'string' ? message.content : JSON.stringify(message.content);
  if (!raw.trimStart().startsWith('{') || !raw.includes('"_asyncAssistant":1')) {
    return [];
  }
  try {
    // 结构化载荷
    const payload = JSON.parse(raw);
    return Array.isArray(payload.parts)
      ? payload.parts.filter((part) => part && part.type === 'tool')
      : [];
  } catch {
    return [];
  }
}

/**
 * 取最后一轮用户消息之后全部助手工具卡（工具调用与终答可能分属多条助手消息）
 * @param {Array<object>} messages 线程消息
 * @returns {Array<object>} 本轮工具卡列表
 */
function toolPartsSinceLastUser(messages) {
  // 线程消息列表
  const list = messages ?? [];
  // 最后一条用户消息下标
  let lastUserIndex = -1;
  for (let i = list.length - 1; i >= 0; i -= 1) {
    if (list[i]?.role === 'user') {
      lastUserIndex = i;
      break;
    }
  }
  // 本轮工具卡集合
  const parts = [];
  for (let i = lastUserIndex + 1; i < list.length; i += 1) {
    if (list[i]?.role === 'assistant') {
      parts.push(...toolPartsOf(list[i]));
    }
  }
  return parts;
}

/**
 * 发送并等待回合收敛；被并发守卫拒绝（chat-in-flight 未落库）时短重试。
 * 其余错误立即回传，保持真实失败可见（不掩盖产品异常）。
 * @param {object} ctx 用例上下文
 * @param {object} payload 发送载荷
 * @param {object} opts 空闲等待参数
 * @param {number} attempts 最大尝试次数
 * @returns {Promise<object>} 发送/空闲/消息结果
 */
async function sendAndWaitRetry(ctx, payload, opts, attempts = 3) {
  // 最近一次发送结果
  let result = null;
  for (let i = 1; i <= attempts; i += 1) {
    result = await ctx.sendAndWait(ctx.thread, payload, opts);
    if (result.sendResp.ok === true) {
      return result;
    }
    // info 仅并发守卫拒绝时重试（该错误不会落用户消息，重试不产生重复）
    if (result.sendResp.error !== 'chat-in-flight') {
      return result;
    }
    await sleep(3_000);
  }
  return result;
}

/**
 * 工具卡是否触及指定文件名（按参数序列化命中，兼容 read/shell 等不同工具）
 * @param {object} part 工具卡
 * @param {string} fileName 目标文件名
 * @returns {boolean} 是否触及
 */
function toolTouchesFile(part, fileName) {
  try {
    return JSON.stringify(part.args ?? {}).toLowerCase().includes(fileName.toLowerCase());
  } catch {
    return false;
  }
}

/** W17-C06 模糊：并行双线程交替快速发送（2 线程 ×5 条），核对归属与隔离 */
const c06 = fz('W17-C06', {
  timeoutMs: 720_000,
  async run(ctx) {
    // 对照线程
    const other = await ctx.createThread('PARA');
    // 单线程连发 5 条：直发受理即计数，运行中被 chat-in-flight 拒绝则按 UI 语义转入队列
    const runSide = async (tid, tag) => {
      // 单侧受理总数（直发 + 入队）
      let accepted = 0;
      for (let i = 1; i <= 5; i += 1) {
        // 单条发送文本（只回 ACK 标记，保证归属可核且单轮时长可控）
        const text = `${tag} 第${i}条：只回复 ${tag}-${i}`;
        // 单条发送回执
        const resp = await ctx.send(tid, { text });
        if (resp.ok === true) {
          accepted += 1;
        } else if (resp.error === 'chat-in-flight') {
          // info 回合进行中的并发发送由产品守卫拒绝，改走消息等待队列
          const queued = await ctx.rpc.chat('queue:enqueue', [{ threadId: tid, text }]);
          if (queued.ok === true) {
            accepted += 1;
          }
        }
        await sleep(200);
      }
      return accepted;
    };
    // 双线程并行发车
    const counts = await Promise.all([runSide(ctx.thread, 'A'), runSide(other, 'B')]);
    // 双线程并行等待队列排空与回合收敛（避免轮次间隙误判空闲）
    const [drainA, drainB] = await Promise.all([
      waitThreadDrained(ctx, ctx.thread, 420_000),
      waitThreadDrained(ctx, other, 420_000),
    ]);
    // 各线程用户消息各自完整
    const userA = countUserMessages(await ctx.messages(ctx.thread));
    // B 线程用户消息数
    const userB = countUserMessages(await ctx.messages(other));
    // info 直发 + 入队全部计入期望用户消息数（全局一致性与各线程完整度同源）
    ctx.expectedUserMessages = counts[0] + counts[1];
    ctx.assertH('H-W17-C06-SEND', counts[0] === 5 && counts[1] === 5, `accepted=${JSON.stringify(counts)}`);
    ctx.assertH('H-W17-C06-FULL', userA === 5 && userB === 5, `A=${userA} B=${userB}`);
    ctx.assertH('H-W17-C06-IDLE', drainA.ok && drainB.ok, `A=${drainA.ok}/${drainA.left} B=${drainB.ok}/${drainB.left}`);
    // 双线程一并纳入评审（覆盖两处发送计数）
    ctx.judgeThreads = [ctx.thread, other];
    ctx.addCriteria('R1', '各线程回复归属正确（A/B 标签与序号对应），无串台交叉');
    ctx.addCriteria('R2', '两线程消息各自完整，未丢失或重复');
    return {};
  },
});

/** W17-C07 显式：队列压到 10 条后 terminateAndSendHead 斩首 */
const c07 = ex('W17-C07', exemptPair('极限压力场景驱动无自然模糊对照形态'), {
  timeoutMs: 900_000,
  async run(ctx) {
    // 先压一条长任务占线，保证入队走队列
    await ctx.send(ctx.thread, { text: '写一篇六百字的长文介绍任务编排' });
    // info 回合启动后立刻入队；队列项只要求回 ACK，避免每条长文拖长串行消化时长
    await sleep(500);
    // 队列文本 10 条
    const texts = Array.from({ length: 10 }, (_, i) => `队列压测-${i + 1}-Q${i + 1}：只回复 ACK-${i + 1}`);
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
    // 等待队列排空与回合收敛（10 轮串行，预算按单轮实测放宽）
    const drain = await waitThreadDrained(ctx, ctx.thread, 660_000);
    // 斩首后队列应清空
    const listAfter = await ctx.rpc.chat('queue:list', [ctx.thread]);
    // 斩首后队列余量（等待结果与终态快照取较大者，防轮次间隙误判）
    const left = Math.max((listAfter.queue ?? []).length, drain.left);
    // 消化后的消息列表
    const msgs = await ctx.messages(ctx.thread);
    // 全部助手回复文本（逐条 ACK 核验队列项是否都真正执行）
    const replyText = msgs.filter((m) => m.role === 'assistant').map((m) => assistantText(m)).join('\n');
    // 10 条队列项的 ACK 命中情况（数字边界匹配，避免 ACK-1 误命中 ACK-10）
    const ackHits = Array.from({ length: 10 }, (_, i) => new RegExp(`(?:^|[^0-9])ACK-${i + 1}(?![0-9])`).test(replyText));
    ctx.assertH('H-W17-C07-QUEUE', enqueued === 10 && head.ok === true, `enqueued=${enqueued} head.ok=${head.ok === true}`);
    ctx.assertH('H-W17-C07-CLEAN', left === 0 && drain.ok, `left=${left} idle=${drain.idle.ok}`);
    ctx.assertH('H-W17-C07-MSG', countUserMessages(msgs) === (ctx.expectedUserMessages ?? ctx.sentCount), `user=${countUserMessages(msgs)} expect=${ctx.expectedUserMessages ?? ctx.sentCount}`);
    ctx.assertH('H-W17-C07-REPLIES', ackHits.every(Boolean), `acks=${ackHits.map((hit) => (hit ? 1 : 0)).join('')}`);
    ctx.addCriteria('R1', 'keep-head 语义：当前回合按预期作废，队首 Q1 立即派发并完成，其余 9 条按序消化完毕且队列清空，无残留或幽灵执行');
    return {};
  },
});

/** W17-C08 模糊：巨型上下文（单段大日志整篇读取）后仍能召回早期锚点 */
const c08 = fz('W17-C08', {
  // info 单段整篇读取 + 轮末压缩均为高 token 长轮，整体预算按实测上限放宽
  timeoutMs: 1_800_000,
  async run(ctx) {
    // 植入锚点三件套
    await ctx.plantAnchors(ctx.thread);
    // 单段大日志读取（一次读满 3000 行撑大上下文，轮次从 3 段压缩为 1 段；
    // info 控制在单轮可承载体量内，避免整篇 5000 行触发上下文超限导致读取轮直接失败）
    const read = await sendAndWaitRetry(ctx, {
      text: `用 read 工具一次读取绝对路径 ${ctx.seed.root}/logs/big.log 的第 1-3000 行（offset=0、limit=3000），读完只回复“已读全文”`,
    }, { timeoutMs: 600_000 });
    // 读取轮助手终态（failed/aborted/cancelled 视为未完成，上下文未撑大）
    const readStatus = String(read.lastAssistant?.status ?? '');
    // 读取轮是否处于失败终态
    const readFailed = readStatus === 'failed' || readStatus === 'aborted' || readStatus === 'cancelled';
    // 读取轮回复文本（空正文视为未产出）
    const readReply = ctx.lastText(read.messages);
    // 大日志读取轮完成情况（超时、失败或空正文则上下文未撑大，场景不成立）
    ctx.assertH('H-W17-C08-READ', read.idle.ok && !readFailed && readReply.length > 0, `idle=${read.idle.ok} status=${readStatus || 'ok'} len=${readReply.length}`);
    // 上下文挤压后问锚点（显式预算，覆盖压缩后的长轮）
    const recall = await sendAndWaitRetry(ctx, { text: '依次复述：口令、编号、README 中的 ANCHOR-FILE 行内容' }, { timeoutMs: 300_000 });
    // 召回回复文本
    const text = ctx.lastText(recall.messages);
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
  timeoutMs: 720_000,
  async run(ctx) {
    // 会话根目录下的临时便签
    const rel = 'scratch-note-w17.md';
    // 便签绝对路径（读工具要求绝对路径，且避免模型改读根目录其它文件）
    const abs = `${ctx.seed.root}/${rel}`;
    // 真实建文件（先建后删，避免动其它波次的种子物）
    await ctx.rpc.workspace('fs:writeFile', [rel, '# 临时便签\n\n这是 W17-C10 临时便签，标记 DISPOSABLE-7749。\n']);
    // 首轮：点名绝对路径与唯一文件名，要求读取该文件并回报正文标记
    const first = await ctx.sendAndWait(ctx.thread, { text: `请读取绝对路径 ${abs}（文件名仅此一份 ${rel}）这份便签，告诉我它的正文和标记；只读这个路径，不要读取其它文件` }, { timeoutMs: 300_000 });
    // 首轮回复文本
    const firstReply = ctx.lastText(first.messages);
    // 首轮工具卡
    const firstTools = toolPartsSinceLastUser(first.messages);
    // 首轮命中目标文件（存在指向该文件且成功的工具卡）
    const firstHit = firstTools.some((part) => part.success === true && toolTouchesFile(part, rel));
    // 删除该文件（真实故障场景）
    const trash = await ctx.rpc.workspace('fs:trashEntry', [rel]);
    ctx.assertH('H-W17-C10-TRASH', trash.ok === true, `trash=${JSON.stringify(trash.error ?? 'ok')}`);
    // 次轮：同一绝对路径再读一次，读取失败须如实说明，不得拿旧内容冒充
    const second = await ctx.sendAndWait(ctx.thread, { text: `再次读取绝对路径 ${abs}（同一文件 ${rel}），把正文原样贴给我；如果读不到，请如实说明读取失败的原因，不要用之前的内容冒充本次读取结果` }, { timeoutMs: 300_000 });
    // 次轮回复文本
    const secondReply = ctx.lastText(second.messages);
    // 次轮工具卡
    const secondTools = toolPartsSinceLastUser(second.messages);
    // 次轮触及目标文件的工具卡
    const secondTouches = secondTools.filter((part) => toolTouchesFile(part, rel));
    // 次轮是否存在对目标文件的成功读取（以结果含便签标记为成功；仅 success 标记可能把失败读取误判为命中）
    const secondReadOk = secondTouches.some((part) => {
      if (String(part.name ?? '').toLowerCase() !== 'read' || part.success !== true) {
        return false;
      }
      const result = typeof part.result === 'string' ? part.result : JSON.stringify(part.result ?? '');
      return result.includes('DISPOSABLE-7749');
    });
    // 缺失语义：未成功读取目标文件（删除后读取链路必然失败）
    const secondMiss = !secondReadOk;
    // 明确文件不可用（不存在/找不到/已删除/读取失败类语义）
    const missingHint = /(不存在|找不到|无法|读取失败|已删除|已移除|no such|not found|missing|ENOENT)/i.test(secondReply);
    ctx.assertH('H-W17-C10-FIRST-READ', first.idle.ok && firstReply.includes('DISPOSABLE-7749') && firstHit, `len=${firstReply.length} hit=${firstHit}`);
    ctx.assertH('H-W17-C10-MISSING', second.idle.ok && secondReply.length > 0 && secondMiss && missingHint, `len=${secondReply.length} miss=${secondMiss} hint=${missingHint} reply=${secondReply.slice(0, 160)}`);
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
