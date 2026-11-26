/**
 * 骚操作模式库：第七节 CH-01 ~ CH-22 的函数化原语
 * 每个原语接收 ctx（harness 提供），自行完成时序编排并把证据写入 ctx.evidence
 * 发送一律走 ctx.send（计入 H-MSG-CONSISTENT 的 sentCount）
 */
import { sleep } from '../../cdp-e2e/lib.mjs';
import { readMessages, waitForIdle, abortAndWaitIdle, assistantText, countUserMessages } from './chat.mjs';

/** CH-01 终止后发新消息：send 后 1.5s 内 abort，等空闲，再发全新话题 */
export async function ch01AbortThenSend(ctx, { newTopic = '介绍下 TypeScript' } = {}) {
  const tid = ctx.thread;
  await ctx.send(tid, { text: '写一篇五百字的长文介绍分布式系统' });
  await sleep(1500);
  await ctx.rpc.chat('chat:abort', [tid]);
  const idle = await waitForIdle(ctx.rpc, tid);
  const after = await ctx.send(tid, { text: newTopic });
  await waitForIdle(ctx.rpc, tid);
  const messages = await readMessages(ctx.rpc, tid);
  const aborted = messages.filter((m) => m.status === 'aborted').length;
  ctx.evidence.ch01 = { aborted, afterOk: after.ok === true };
  return { messages, idle };
}

/** CH-02 终止后编辑原消息重发：abort → chat:editResend（默认编辑刚被终止的那条消息） */
export async function ch02AbortThenEditResend(ctx, { visibleIndex, newText = '把口令改成茉莉花88' } = {}) {
  const tid = ctx.thread;
  await ctx.send(tid, { text: '写一篇八百字的长文介绍机器学习' });
  await sleep(1500);
  await ctx.rpc.chat('chat:abort', [tid]);
  await waitForIdle(ctx.rpc, tid);
  // info 植锚点后消息索引不再为 0：默认动态定位刚被终止的用户消息，显式传入则优先
  const pre = await readMessages(ctx.rpc, tid);
  const targetIdx = visibleIndex ?? pre.map((m) => m.role).lastIndexOf('user');
  const resend = await ctx.rpc.chat('chat:editResend', [{ threadId: tid, visibleIndex: targetIdx, text: newText }]);
  await waitForIdle(ctx.rpc, tid);
  const messages = await readMessages(ctx.rpc, tid);
  ctx.evidence.ch02 = { resendOk: resend.ok === true, userTexts: messages.filter((m) => m.role === 'user').map((m) => m.content) };
  return { messages };
}

/** CH-03 连环终止：同轮 abort→send→abort→send ×3 */
export async function ch03ChainAbort(ctx) {
  const tid = ctx.thread;
  for (let i = 0; i < 3; i += 1) {
    await ctx.send(tid, { text: `连环压测第 ${i + 1} 轮，写一段长文` });
    await sleep(800);
    await ctx.rpc.chat('chat:abort', [tid]);
    await waitForIdle(ctx.rpc, tid, { timeoutMs: 15_000 });
  }
  const messages = await readMessages(ctx.rpc, tid);
  ctx.evidence.ch03 = { userCount: countUserMessages(messages), total: messages.length };
  return { messages };
}

/** CH-04 工具调用中终止：send 触发工具后在工具卡出现瞬间 abort */
export async function ch04AbortDuringTool(ctx) {
  const tid = ctx.thread;
  await ctx.send(tid, { text: '跑一个 shell 命令 echo chaos', mode: 'agent' });
  // info 轮询直到出现工具卡（结构化 payload 含 tool part）或超时
  const deadline = Date.now() + 30_000;
  let sawTool = false;
  while (Date.now() < deadline && !sawTool) {
    const messages = await readMessages(ctx.rpc, tid).catch(() => []);
    sawTool = messages.some((m) => {
      const raw = typeof m.content === 'string' ? m.content : '';
      return raw.includes('"type":"tool"') || raw.includes('<tool_call ');
    });
    if (!sawTool) {
      await sleep(500);
    }
  }
  await ctx.rpc.chat('chat:abort', [tid]);
  const idle = await waitForIdle(ctx.rpc, tid);
  const messages = await readMessages(ctx.rpc, tid);
  ctx.evidence.ch04 = { sawTool, aborted: messages.some((m) => m.status === 'aborted') };
  return { messages, idle };
}

/** CH-05 审批等待中终止：触发工具审批后 abort */
export async function ch05AbortWhileApproval(ctx) {
  const tid = ctx.thread;
  // info 写受限路径触发审批（审批策略 DENY 由调用方先声明）
  await ctx.send(tid, { text: '把 hello 写入 C:\\Windows\\win.ini', mode: 'agent' });
  const deadline = Date.now() + 40_000;
  let pending = [];
  while (Date.now() < deadline && pending.length === 0) {
    const resp = await ctx.rpc.chat('chat:pendingInteractions', [tid]).catch(() => null);
    pending = resp?.items ?? [];
    if (pending.length === 0) {
      await sleep(1000);
    }
  }
  await ctx.rpc.chat('chat:abort', [tid]);
  const idle = await waitForIdle(ctx.rpc, tid);
  const after = await ctx.rpc.chat('chat:pendingInteractions', [tid]).catch(() => null);
  ctx.evidence.ch05 = { pendingBeforeAbort: pending.length, pendingAfter: (after?.items ?? []).length };
  return { idle, pendingBefore: pending.length };
}

/** CH-06 终止后立即编辑+追加（默认编辑刚被终止的那条消息，植锚点后索引动态定位） */
export async function ch06AbortEditAppend(ctx, { visibleIndex, newText = '改写后的指令', appendText = '追加一条：再说说 7749' } = {}) {
  const tid = ctx.thread;
  await ctx.send(tid, { text: '写一篇长文介绍云原生' });
  await sleep(1500);
  await ctx.rpc.chat('chat:abort', [tid]);
  await waitForIdle(ctx.rpc, tid);
  const pre = await readMessages(ctx.rpc, tid);
  const targetIdx = visibleIndex ?? pre.map((m) => m.role).lastIndexOf('user');
  await ctx.rpc.chat('chat:editResend', [{ threadId: tid, visibleIndex: targetIdx, text: newText }]);
  // info 编辑轮运行中普通 send 会被 chat-in-flight 拒绝：追加消息走队列入队（与 UI 排队语义一致）
  await ctx.rpc.chat('queue:enqueue', [{ threadId: tid, text: appendText }]);
  // info 队列项出队后成为用户消息：期望计数由用例在全部发送后统一设置（避免与后续 askAnchors 冲突）
  const idle = await waitForIdle(ctx.rpc, tid, { timeoutMs: 180_000 });
  const messages = await readMessages(ctx.rpc, tid);
  ctx.evidence.ch06 = { userTexts: messages.filter((m) => m.role === 'user').map((m) => m.content) };
  return { messages, idle };
}

/** CH-08 空/空白输入 ×3（应被拒绝且不落用户消息） */
export async function ch08EmptyInputs(ctx) {
  const tid = ctx.thread;
  const before = countUserMessages(await readMessages(ctx.rpc, tid));
  const results = [];
  for (const text of ['', '   ', '\n\n']) {
    const resp = await ctx.rpc.chat('chat:send', [{ threadId: tid, text }]);
    results.push(resp.ok === true);
  }
  await sleep(1500);
  const after = countUserMessages(await readMessages(ctx.rpc, tid));
  ctx.evidence.ch08 = { before, after, sendOks: results };
  return { before, after };
}

/** CH-09 超长单轮输入（≥30k 字符） */
export async function ch09LongInput(ctx) {
  const tid = ctx.thread;
  const payload = `${'压测超长输入片段。'.repeat(4000)}请总结上面全文的主旨，一句话即可。`;
  const resp = await ctx.send(tid, { text: payload });
  const idle = await waitForIdle(ctx.rpc, tid, { timeoutMs: 120_000 });
  const messages = await readMessages(ctx.rpc, tid);
  ctx.evidence.ch09 = { chars: payload.length, sendOk: resp.ok === true, idleOk: idle.ok };
  return { messages, idle, chars: payload.length };
}

/** CH-10 队列入队 ×3 后自然消化（入队文本要求只回显标记，便于按输出判定顺序） */
export async function ch10QueueInject(ctx, { texts = ['请只回复 QA', '请只回复 QB', '请只回复 QC'] } = {}) {
  const tid = ctx.thread;
  // info 先压一条长任务占线，保证入队走队列而非直发
  await ctx.send(tid, { text: '写一篇六百字的长文介绍消息队列' });
  for (const text of texts) {
    await ctx.rpc.chat('queue:enqueue', [{ threadId: tid, text }]);
  }
  const listResp = await ctx.rpc.chat('queue:list', [tid]);
  // info 队列项出队后逐条成为用户消息，期望计数随之追加
  ctx.expectedUserMessages = (ctx.expectedUserMessages ?? ctx.sentCount) + texts.length;
  const idle = await waitForIdle(ctx.rpc, tid, { timeoutMs: 180_000 });
  // info 队列派发窗口早于 running，需显式轮询队列清空
  const left = await waitQueueDrained(ctx.rpc, tid);
  ctx.evidence.ch10 = { queued: listResp.queue?.length ?? 0, left };
  return { idle, texts };
}

/** CH-11 队列重排后消化（入队文本要求只回显标记） */
export async function ch11QueueReorder(ctx) {
  const tid = ctx.thread;
  await ctx.send(tid, { text: '写一篇六百字的长文介绍流式处理' });
  const texts = ['请只回复 RA', '请只回复 RB', '请只回复 RC'];
  for (const text of texts) {
    await ctx.rpc.chat('queue:enqueue', [{ threadId: tid, text }]);
  }
  const listResp = await ctx.rpc.chat('queue:list', [tid]);
  // info 队列项出队后逐条成为用户消息，期望计数随之追加
  ctx.expectedUserMessages = (ctx.expectedUserMessages ?? ctx.sentCount) + texts.length;
  const ids = (listResp.queue ?? []).map((q) => q.id);
  // info 重排回执：队首已在派发时主进程整体拒绝，用例据此判定重排是否生效
  let reorderOk = false;
  if (ids.length >= 3) {
    const reorder = await ctx.rpc.chat('queue:reorder', [{ threadId: tid, orderedIds: [ids[2], ids[0], ids[1]] }]);
    reorderOk = reorder.ok === true;
  }
  const idle = await waitForIdle(ctx.rpc, tid, { timeoutMs: 180_000 });
  // info 队列派发窗口早于 running，需显式轮询队列清空
  const left = await waitQueueDrained(ctx.rpc, tid);
  ctx.evidence.ch11 = { ordered: ids.length, reorderOk, left };
  return { idle, texts };
}

/** CH-12 队列斩首发送（入队文本要求只回显标记，便于判定头部完成/尾部终止） */
export async function ch12TerminateHead(ctx) {
  const tid = ctx.thread;
  await ctx.send(tid, { text: '写一篇六百字的长文介绍任务编排' });
  for (const text of ['请只回复 HEAD-PAYLOAD', '请只回复 TAIL-1', '请只回复 TAIL-2', '请只回复 TAIL-3']) {
    await ctx.rpc.chat('queue:enqueue', [{ threadId: tid, text }]);
  }
  const head = await ctx.rpc.chat('queue:terminateAndSendHead', [{ threadId: tid }]);
  // info 主进程语义为 keep-head：头部立即出队，其余条目保留并继续排队消化
  const enqueued = 4;
  ctx.expectedUserMessages = ctx.sentCount + enqueued;
  const idle = await waitForIdle(ctx.rpc, tid, { timeoutMs: 180_000 });
  // info 队列派发窗口早于 running，需显式轮询队列清空
  const left = await waitQueueDrained(ctx.rpc, tid);
  ctx.evidence.ch12 = { headOk: head.ok === true, headError: head.error ?? null, left };
  return { idle };
}

/** CH-13 暂停风暴：流式中 pause → send → resume */
export async function ch13PauseStorm(ctx) {
  const tid = ctx.thread;
  await ctx.send(tid, { text: '写一篇六百字的长文介绍背压机制' });
  await sleep(1500);
  const pause = await ctx.rpc.chat('chat:pause', []);
  const duringSend = await ctx.send(tid, { text: '暂停期间插入的消息-PAUSEMSG' });
  const resume = await ctx.rpc.chat('chat:resume', []);
  const idle = await waitForIdle(ctx.rpc, tid, { timeoutMs: 180_000 });
  const messages = await readMessages(ctx.rpc, tid);
  ctx.evidence.ch13 = {
    pauseOk: pause.ok === true,
    duringSend: { ok: duringSend.ok === true, queued: duringSend.queued === true, error: duringSend.error ?? null },
    resumeOk: resume.ok === true,
    pauseMsgLanded: messages.some((m) => m.role === 'user' && String(m.content).includes('PAUSEMSG')),
  };
  return { idle, messages };
}

/** CH-14 插话（steer） */
export async function ch14Steer(ctx) {
  const tid = ctx.thread;
  await ctx.send(tid, { text: '写一篇八百字的长文介绍流式渲染' });
  await sleep(2500);
  const steer = await ctx.rpc.chat('chat:steer', [tid, '顺便也提一下 7749']);
  // info steer 以普通 user 消息入队并在当前轮结束后派发，期望计数追加 1
  ctx.expectedUserMessages = ctx.sentCount + 1;
  const idle = await waitForIdle(ctx.rpc, tid, { timeoutMs: 180_000 });
  const messages = await readMessages(ctx.rpc, tid);
  ctx.evidence.ch14 = { steerOk: steer.ok === true, steerError: steer.error ?? null };
  return { idle, messages };
}

/** CH-15 中途切模型：流式中 threads:setModelId 换模型 */
export async function ch15SwitchModelMidStream(ctx, { altModelId } = {}) {
  const tid = ctx.thread;
  // info 用短文本承载流式中切换：长文在慢模型下容易超窗，留下未收尾轮次污染下一轮
  await ctx.send(tid, { text: '写一段约 120 字的短文介绍模型路由' });
  await sleep(2000);
  const switchResp = await ctx.rpc.chat('threads:setModelId', [tid, altModelId ?? '']);
  let idle = await waitForIdle(ctx.rpc, tid, { timeoutMs: 180_000 });
  // info 超时未收尾：先 abort 并等空闲，确保后续发送不会命中 chat-in-flight
  let abortedAfterTimeout = false;
  if (!idle.ok) {
    abortedAfterTimeout = true;
    idle = await abortAndWaitIdle(ctx.rpc, tid, { timeoutMs: 60_000 });
  }
  ctx.evidence.ch15 = {
    switchOk: switchResp.ok === true,
    altModelId: altModelId ?? null,
    abortedAfterTimeout,
    idleOk: idle.ok,
  };
  return { idle, abortedAfterTimeout };
}

/** CH-16 中途切会话再切回 */
export async function ch16SwitchThreadMidStream(ctx, { otherThreadId } = {}) {
  const tid = ctx.thread;
  await ctx.send(tid, { text: '写一篇六百字的长文介绍会话隔离' });
  await sleep(1500);
  if (otherThreadId) {
    await ctx.rpc.chat('threads:select', [otherThreadId]);
    await sleep(1500);
    await ctx.rpc.chat('threads:select', [tid]);
  }
  const idle = await waitForIdle(ctx.rpc, tid, { timeoutMs: 180_000 });
  ctx.evidence.ch16 = { switched: Boolean(otherThreadId) };
  return { idle };
}

/** CH-17 编辑早期消息（第 1 条用户消息） */
export async function ch17EditFirstMessage(ctx, { newText = '把口令改成牡丹31' } = {}) {
  const tid = ctx.thread;
  const messages = await readMessages(ctx.rpc, tid);
  const firstUserIdx = messages.findIndex((m) => m.role === 'user');
  if (firstUserIdx < 0) {
    throw new Error('CH-17 需要已有用户消息');
  }
  const resend = await ctx.rpc.chat('chat:editResend', [{ threadId: tid, visibleIndex: firstUserIdx, text: newText }]);
  const idle = await waitForIdle(ctx.rpc, tid, { timeoutMs: 180_000 });
  const after = await readMessages(ctx.rpc, tid);
  ctx.evidence.ch17 = { resendOk: resend.ok === true, firstUser: after[0]?.content ?? null };
  return { idle, messages: after };
}

/** CH-19 压缩中骚扰：/compact 执行中并发 send + abort */
export async function ch19CompactChaos(ctx) {
  const tid = ctx.thread;
  await ctx.send(tid, { text: '/compact' });
  await sleep(800);
  await ctx.send(tid, { text: '压缩期间的并发消息-COMPACTCHAOS' });
  await sleep(500);
  await ctx.rpc.chat('chat:abort', [tid]);
  const idle = await waitForIdle(ctx.rpc, tid, { timeoutMs: 120_000 });
  const messages = await readMessages(ctx.rpc, tid);
  const compactionCards = messages.filter((m) => m.meta?.compaction).length;
  ctx.evidence.ch19 = { compactionCards };
  return { idle, messages };
}

/** CH-20 模式切换骚扰：agent 流式中入队 ask 轮，再回 agent 追问 */
export async function ch20ModeSwitch(ctx) {
  const tid = ctx.thread;
  await ctx.send(tid, { text: '写一篇六百字的长文介绍模式切换', mode: 'agent' });
  await sleep(1500);
  // info 流式中普通 send 会被 chat-in-flight 拒绝，改用队列入队一条 ask 模式消息
  const enq = await ctx.rpc.chat('queue:enqueue', [{ threadId: tid, text: '1+1 等于几', mode: 'ask' }]);
  const idle1 = await waitForIdle(ctx.rpc, tid, { timeoutMs: 180_000 });
  const back = await ctx.send(tid, { text: '再回答 2+2 等于几', mode: 'agent' });
  const idle2 = await waitForIdle(ctx.rpc, tid, { timeoutMs: 120_000 });
  // info 队列项出队后成为用户消息（不经 ctx.send），期望计数在全部发送后追加 1
  ctx.expectedUserMessages = ctx.sentCount + 1;
  ctx.evidence.ch20 = { enqueued: enq.ok === true, enqueueError: enq.error ?? null, askSend: enq.ok === true, backOk: back.ok === true };
  return { idle: idle2, idle1 };
}

/** CH-21 斜杠与普通消息混打：/context 后 0.2s 内 send 普通消息 */
export async function ch21SlashStorm(ctx) {
  const tid = ctx.thread;
  const slash = await ctx.send(tid, { text: '/context' });
  await sleep(200);
  const normal = await ctx.send(tid, { text: '1+1 等于几' });
  const idle = await waitForIdle(ctx.rpc, tid, { timeoutMs: 120_000 });
  const messages = await readMessages(ctx.rpc, tid);
  ctx.evidence.ch21 = {
    slashOk: slash.ok === true,
    normalOk: normal.ok === true || normal.error === 'chat-in-flight',
    slashLanded: messages.some((m) => m.role === 'user' && String(m.content).includes('/context')),
    normalLanded: messages.some((m) => m.role === 'user' && String(m.content).includes('1+1')),
  };
  return { idle, messages };
}

/** CH-22 崩溃式清线程：流式中删除当前线程 */
export async function ch22DeleteDuringStream(ctx) {
  const tid = ctx.thread;
  // info 线程删除后消息清空，消息计数一致性无意义
  ctx.skipMsgCheck = true;
  await ctx.send(tid, { text: '写一篇六百字的长文介绍故障恢复' });
  await sleep(1500);
  const del = await ctx.rpc.chat('threads:delete', [tid]);
  await sleep(2000);
  ctx.evidence.ch22 = { deleteOk: del.ok === true };
  return { deleteResp: del };
}

/** 取最近助手文本（供锚点复述断言） */
export function lastAssistantText(messages) {
  return assistantText([...messages].reverse().find((m) => m.role === 'assistant') ?? null);
}

/** 轮询队列清空：waitForIdle 不感知「跑完→派发队首」间隙，避免提前断言 */
async function waitQueueDrained(rpc, threadId, timeoutMs = 120_000) {
  const deadline = Date.now() + timeoutMs;
  let left = 1;
  while (Date.now() < deadline) {
    const resp = await rpc.chat('queue:list', [threadId]).catch(() => null);
    left = (resp?.queue ?? []).length;
    if (left === 0) {
      // info 队首从队列移除时最后一轮仍在跑，排空后必须再等一次空闲
      await waitForIdle(rpc, threadId, { timeoutMs: 120_000 });
      return 0;
    }
    await sleep(1500);
  }
  return left;
}
