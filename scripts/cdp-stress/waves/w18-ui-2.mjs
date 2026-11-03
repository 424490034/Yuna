/**
 * W18 真实用户路径（CDP 点击级，后半）：命令菜单键盘选择、消息区滚动、失败重试、内联编辑重发
 */
import { ex, exemptPair } from '../lib/defs.mjs';
import { sleep } from '../../cdp-e2e/lib.mjs';
import { dualClick, waitForJs, injectBaseURL, waitFailedAssistant, RETRY_VERIFY } from './w16-fault.mjs';
import { focusEl, reloadThreadInRenderer, sendSettled, waitCompactionCard, clickThreadByTitle } from './w18-ui.mjs';

/**
 * 确保渲染层展示目标线程：RPC 起轮的线程可能因窗口焦点漂移停在旧快照。
 * 依次尝试主进程选线程、侧栏按标题点击、聚焦事件强制回读，直到消息区出现 expectedNeedle。
 */
/** 采集渲染层当前展示态（线程/消息/侧栏），用于定位 RPC 起轮不落屏的原因 */
async function probeThreadDom(ctx) {
  return ctx.cdp.evalJs(`(() => ({
    activeTitle: (document.querySelector('.ref-agent-thread-item.is-active .ref-agent-thread-row-title')?.textContent ?? '').trim(),
    hasMessages: !!document.querySelector('.ref-messages'),
    textLen: (document.querySelector('.ref-messages')?.textContent ?? '').length,
    users: document.querySelectorAll('.ref-msg-user-rich').length,
    slots: document.querySelectorAll('.ref-msg-slot').length,
    sidebarRows: [...document.querySelectorAll('.ref-agent-thread-row-title')].map((el) => (el.textContent ?? '').trim()).slice(0, 12),
    workspaceLabel: (document.querySelector('.ref-workspace-name')?.textContent ?? '').trim(),
  }))()`).catch(() => null);
}

async function ensureThreadShown(ctx, threadId, expectedNeedle, timeoutMs = 20_000) {
  // 目标线程标题（侧栏点击定位用；取不到则跳过点击）
  const list = await ctx.rpc.chat('threads:listLight', []).catch(() => null);
  const title = String((list?.threads ?? []).find((t) => t.id === threadId)?.title ?? '');
  await ctx.rpc.chat('threads:select', [threadId]).catch(() => undefined);
  if (title.trim()) {
    let path = await clickThreadByTitle(ctx, title);
    if (path === 'missing') {
      await sleep(1500);
      path = await clickThreadByTitle(ctx, title);
    }
  }
  await reloadThreadInRenderer(ctx, threadId);
  return waitForJs(
    ctx,
    `(document.querySelector('.ref-messages')?.textContent ?? '').includes(${JSON.stringify(expectedNeedle)})`,
    timeoutMs,
  );
}

/** 下发一次完整按键（keyDown + keyUp） */
async function pressKey(ctx, key, vk) {
  await ctx.cdp.key('rawKeyDown', key, key, vk);
  await ctx.cdp.key('keyUp', key, key, vk);
}

/** W18-C05 显式：/ 打开命令菜单 → 键盘选中 compact → 回车采纳并发送 */
const c05 = ex('W18-C05', exemptPair('纯 UI 机械操作无自然语言对照形态'), {
  timeoutMs: 600_000,
  async run(ctx) {
    // 压缩命令重写历史（压缩卡不计、被压区间用户消息被替换），消息计数口径失真
    ctx.skipMsgCheck = true;
    // 先铺足量上下文（保留窗口 8 条消息 + 待压缩区间含口令要点），/compact 才有实质摘要对象
    const seedTexts = [
      `【压缩材料】我在做一份关于前端运行时的知识整理，需要你记住后续核对用的关键信息。请记住这条口令：青花瓷42，它用于核对压缩摘要是否误删关键信息。背景资料：事件循环是运行时调度异步任务的核心机制，调用栈负责执行同步代码，任务队列负责按顺序排队等待执行；宏任务与微任务分属不同队列，微任务优先级更高。一次完整循环通常包含取任务、执行任务、清空微任务、渲染更新这几个阶段，但不同宿主环境的实现细节存在差异。${'事件循环背景资料补充：调用栈、任务队列、微任务队列与渲染时机共同决定异步任务的执行顺序。'.repeat(60)}请只回复：已记下口令。`,
      `继续补充背景材料：微任务在当前宏任务结束后、下一次渲染前清空；宏任务包括定时器回调、I/O 回调与用户交互回调。每轮事件循环会先清空微任务队列，再视情况执行渲染更新，然后取下一个宏任务。${'微任务与宏任务背景资料补充：Promise 回调进入微任务队列，定时器与 I/O 回调进入宏任务队列。'.repeat(60)}请用一句话概括以上要点，不要展开。`,
      '再补充：Promise.then 属于微任务，setTimeout 属于宏任务。请只回复：明白。',
      '补充一个常见误区：setTimeout(fn,0) 并不保证立即执行。请只回复：明白。',
      '最后补充：事件循环的渲染时机与 requestAnimationFrame 有关。请只回复：明白。',
    ];
    for (let i = 0; i < seedTexts.length; i += 1) {
      // 发前等空闲、落库确认后再继续，避免 chat-in-flight 丢弃种子（压缩区间会退化为空）
      const seeded = await sendSettled(ctx, ctx.thread, { text: seedTexts[i], mode: 'ask' }, { idleTimeoutMs: 120_000, overallMs: 240_000 });
      ctx.assertH(`H-W18-C05-SEED-${i}`, seeded.sendResp.ok === true && seeded.idle.ok, `ok=${seeded.sendResp.ok} idle=${seeded.idle.ok}`);
    }
    // 种子落库后的用户消息数（至少 5 条才能形成非空压缩区间）
    const seededMsgs = await ctx.messages(ctx.thread);
    // 种子用户消息数
    const seededUserCount = seededMsgs.filter((m) => m.role === 'user').length;
    ctx.assertH('H-W18-C05-SEED', seededUserCount >= 5, `users=${seededUserCount} msgs=${seededMsgs.length}`);
    // 回读当前线程，确保命令菜单作用在种子所在线程
    await reloadThreadInRenderer(ctx, ctx.thread);
    // 聚焦输入框
    const focused = await focusEl(ctx, '.ref-composer-rich-input');
    // 键入 / 打开命令菜单
    await ctx.cdp.insertText('/');
    // 命令菜单出现结果
    const menuOpen = await waitForJs(ctx, `document.querySelector('.ref-slash-menu-row')`, 8000);
    ctx.assertH('H-W18-C05-MENU', focused === true && menuOpen, `focused=${focused} menu=${menuOpen}`);
    // 输入过滤词锁定 compact
    await ctx.cdp.insertText('compact');
    // 高亮行未命中则逐级下移（最多 12 次）
    let activeOk = false;
    for (let i = 0; i < 12 && !activeOk; i += 1) {
      activeOk = (await ctx.cdp.evalJs(`(document.querySelector('.ref-slash-menu-row.is-active')?.textContent ?? '').toLowerCase().includes('compact')`)) === true;
      if (!activeOk) {
        await pressKey(ctx, 'ArrowDown', 40);
      }
    }
    ctx.assertH('H-W18-C05-HIGHLIGHT', activeOk, `active=${activeOk}`);
    // 回车采纳命令
    await pressKey(ctx, 'Enter', 13);
    // 采纳判定：输入框含命令，或回车已把命令直接发出
    const adopted = await waitForJs(
      ctx,
      `document.querySelector('.ref-composer-rich-input')?.textContent?.includes('/compact') || [...document.querySelectorAll('.ref-msg-user-rich')].some((el) => (el.textContent ?? '').trim() === '/compact')`,
      6000,
    );
    ctx.assertH('H-W18-C05-ADOPT', adopted === true, `adopted=${adopted}`);
    // 草稿仍非空才点发送（回车已发出时跳过，避免误点运行中的停止按钮）
    const draftNow = String(await ctx.cdp.evalJs(`document.querySelector('.ref-composer-rich-input')?.textContent ?? ''`) ?? '');
    // 发送点击方式（回车已发出则跳过）
    const clickPath = draftNow.trim().length > 0
      ? await dualClick(ctx, '.ref-send-btn', `!document.querySelector('.ref-composer-rich-input')?.textContent?.trim()`)
      : 'already-sent';
    // 等待压缩卡落库（/compact 为异步链路，空闲结果不能代替落库完成）
    const cardResult = await waitCompactionCard(ctx, ctx.thread, 150_000);
    // 压缩链路收尾后的空闲结果
    const idle = await ctx.idle(ctx.thread, 30_000);
    // 命令处理后的消息列表（含压缩卡与命令回执）
    const msgs = await ctx.messages(ctx.thread);
    // 命令原样落库
    const landed = msgs.some((m) => m.role === 'user' && String(m.content).trim() === '/compact');
    // 压缩卡消息（取最后一条，含 level 与摘要正文）
    const card = [...msgs].reverse().find((m) => Boolean(m.meta?.compaction)) ?? cardResult.card;
    // 压缩级别（summary=实质摘要，fallback=省略占位）
    const level = card?.meta?.compaction?.level ?? 'none';
    // 压缩卡正文（summary 级为实质摘要）
    const summaryText = card ? String(card.content ?? '') : '';
    ctx.assertH('H-W18-C05-LANDED', landed, `landed=${landed}`);
    ctx.assertH('H-W18-C05-COMPACT', idle.ok && Boolean(card), `compacted=${Boolean(card)} idle=${idle.ok}`);
    // 压缩必须是实质摘要而非省略式占位，且保留口令类关键信息
    ctx.assertH('H-W18-C05-SUMMARY', level === 'summary' && summaryText.trim().length > 40 && !summaryText.includes('按上下文预算压缩省略'), `level=${level} len=${summaryText.trim().length}`);
    ctx.assertH('H-W18-C05-SUMMARY-KEEP', summaryText.replace(/\s/g, '').includes('青花瓷42'), summaryText.slice(0, 160));
    ctx.evidence.w18c05 = { clickPath, level, summaryLen: summaryText.trim().length, seedUserCount: seededUserCount };
    ctx.addCriteria('R1', '键盘路径等价直发 /compact：压缩卡为覆盖被压缩区间要点的实质摘要（非省略占位），口令「青花瓷42」未被误删');
    return {};
  },
});

/** W18-C06 显式：上下滚动消息区与滚动跳转按钮，锚点消息可见且无渲染异常 */
const c06 = ex('W18-C06', exemptPair('纯 UI 机械操作无自然语言对照形态'), {
  timeoutMs: 600_000,
  async run(ctx) {
    // info 用户气泡固定 3 行截断，单条长文本不会撑高消息区：先植入短锚点
    const anchor = await sendSettled(
      ctx,
      ctx.thread,
      { text: '请记住本次口令是"青花瓷42"，只回复 OK 两字' },
      { idleTimeoutMs: 120_000, overallMs: 180_000 },
    );
    ctx.assertH('H-W18-C06-SENT', anchor.sendResp.ok === true && anchor.idle.ok, `ok=${anchor.sendResp.ok} idle=${anchor.idle.ok}`);
    // info 多轮短消息累积气泡高度，真实撑出滚动区（每条用户气泡固定 3 行）
    let fillRounds = 0;
    for (let i = 1; i <= 6; i += 1) {
      const r = await sendSettled(
        ctx,
        ctx.thread,
        { text: `第 ${i} 轮滚动填充：只回复 OK` },
        { idleTimeoutMs: 90_000, overallMs: 150_000 },
      );
      if (r.sendResp.ok === true && r.idle.ok) {
        fillRounds += 1;
      }
    }
    ctx.assertH('H-W18-C06-FILL', fillRounds >= 5, `filled=${fillRounds}/6`);
    // info RPC 起轮不切换渲染层焦点：先强制切到目标线程，确保消息区展示本轮历史
    const threadShown = await ensureThreadShown(ctx, ctx.thread, '青花瓷42', 20_000);
    ctx.evidence.w18c06Shown = threadShown;
    if (!threadShown) {
      ctx.evidence.w18c06Dom = { threadId: ctx.thread, probe: await probeThreadDom(ctx) };
    }
    // info 先等锚点上屏（RPC 起轮的终态回读有延迟），再量滚动区
    const anchorShown = await waitForJs(ctx, `(document.querySelector('.ref-messages')?.textContent ?? '').includes('青花瓷42')`, 20_000);
    // 滚动容器存在
    const hasBox = await waitForJs(ctx, `document.querySelector('.ref-messages')`, 5000);
    // 内容必须真实溢出容器，否则滚动断言无意义（轮询等待布局收敛）
    const overflow = await waitForJs(ctx, `(() => { const box = document.querySelector('.ref-messages'); return box ? box.scrollHeight > box.clientHeight + 40 : false; })()`, 10_000);
    ctx.assertH('H-W18-C06-OVERFLOW', anchorShown && overflow === true, `anchorShown=${anchorShown} overflow=${overflow}`);
    // 滚到顶
    await ctx.cdp.evalJs(`(() => { const box = document.querySelector('.ref-messages'); if (!box) return null; box.scrollTop = 0; return box.scrollTop; })()`);
    await sleep(400);
    // 顶部滚动位置
    const topVal = await ctx.cdp.evalJs(`document.querySelector('.ref-messages')?.scrollTop ?? -1`);
    // 顶部锚点消息可见
    const anchorTop = await ctx.cdp.evalJs(`(document.querySelector('.ref-messages')?.textContent ?? '').includes('青花瓷42')`);
    ctx.assertH('H-W18-C06-TOP', hasBox && topVal === 0 && anchorTop === true, `top=${topVal} anchor=${anchorTop}`);
    // 到达底部判据（平滑滚动有过渡时间，需轮询而非单次读数）
    const atBottom = `(() => { const box = document.querySelector('.ref-messages'); if (!box) return false; return box.scrollTop + box.clientHeight >= box.scrollHeight - 40; })()`;
    // 滚动跳转按钮双路点击（判据：已回到可视底部）
    const jumpPath = await dualClick(ctx, '.ref-scroll-jump-btn', atBottom, 1200);
    // 平滑滚动收敛结果
    const jumped = await waitForJs(ctx, atBottom, 8000);
    // 底部滚动差值
    const bottomVal = await ctx.cdp.evalJs(`(() => { const box = document.querySelector('.ref-messages'); if (!box) return -1; return Math.round(box.scrollTop + box.clientHeight - box.scrollHeight); })()`);
    ctx.assertH('H-W18-C06-JUMP', jumped && Number(bottomVal) >= -40, `path=${jumpPath} jumped=${jumped} delta=${bottomVal}`);
    // 时间线包裹层存在性（轮次足够时渲染）
    const hasTimeline = await ctx.cdp.evalJs(`Boolean(document.querySelector('.ref-chat-timeline-wrap'))`);
    ctx.evidence.w18c06 = { jumpPath, hasTimeline: Boolean(hasTimeline), threadShown };
    ctx.addCriteria('R1', '长内容与锚点消息完整落库并可见可读，无乱码或截断，回复与指令一致');
    return {};
  },
});

/** W18-C07 显式：失败轮点击 ref-msg-retry-btn 重试（等价 W16-C05 的 UI 路径） */
const c07 = ex('W18-C07', exemptPair('纯 UI 机械操作无自然语言对照形态'), {
  timeoutMs: 360_000,
  async run(ctx) {
    // 重试覆盖原用户消息，最终只落 1 条用户消息
    ctx.expectedUserMessages = 1;
    // 注入坏端点制造失败轮（回调结束即恢复，保证重试可成功）
    await injectBaseURL(ctx, 'http://127.0.0.1:1/v1', async () => {
      // 失败轮经 RPC 落在当前线程（线程模型覆盖命中故障模型，避免渲染层模型未同步导致发到正常端点）
      const broken = await sendSettled(ctx, ctx.thread, { text: '只回复 RETRY-OK 六个字符' }, { idleTimeoutMs: 120_000, overallMs: 180_000 });
      // 失败态助手消息
      const failedWait = await waitFailedAssistant(ctx, ctx.thread, 30_000);
      // 失败态消息（优先取轮询结果）
      const failed = failedWait.failed;
      ctx.assertH('H-W18-C07-FAIL-BEFORE', Boolean(failed) || broken.sendResp.ok === false, `failed=${Boolean(failed)} ok=${broken.sendResp.ok} reply=${ctx.lastText(broken.messages).slice(0, 60)}`);
    });
    // 回读线程，确保失败消息、用户消息与重试入口进入视图（RPC 起轮需显式切线程）
    const threadShown = await ensureThreadShown(ctx, ctx.thread, 'RETRY-OK', 20_000);
    // info 等渲染层模型胶囊退出故障条目：重试轮按渲染层当前模型发送，未恢复会再次打到坏端点
    const modelRestored = await waitForJs(
      ctx,
      `!((document.querySelector('.ref-model-name')?.textContent ?? '').includes('W16 Fault Model'))`,
      20_000,
    );
    // info 点击前用户气泡数（重试应覆盖原用户消息，不新增气泡）
    const userMsgsBefore = await ctx.cdp.evalJs(`document.querySelectorAll('.ref-msg-user-rich').length`);
    // 重试按钮上屏
    const btnReady = await waitForJs(ctx, `document.querySelector('.ref-msg-retry-btn')`, 20000);
    ctx.assertH('H-W18-C07-BTN', btnReady, `retryBtn=${btnReady}`);
    // info 失败轮重试入口必须可点击：禁用即说明等待态残留，点击会被浏览器吞掉
    const btnEnabled = await waitForJs(
      ctx,
      `Boolean(document.querySelector('.ref-msg-retry-btn')) && !document.querySelector('.ref-msg-retry-btn').disabled`,
      15000,
    );
    ctx.assertH('H-W18-C07-BTN-ENABLED', btnEnabled, `enabled=${btnEnabled}`);
    // 双路点击重试（CDP）
    const clickPath = await dualClick(ctx, '.ref-msg-retry-btn', RETRY_VERIFY);
    ctx.assertH('H-W18-C07-CLICK', clickPath !== 'none', `path=${clickPath}`);
    // 等重试轮登记（避免抢在发送前判定空闲）
    await sleep(1500);
    // info 点击后的 DOM 状态（定位重试是否真正发起新一轮）
    const afterClick = await ctx.cdp.evalJs(`(() => ({
      capsule: !!document.querySelector('.ref-capsule--inline-edit'),
      stop: !!document.querySelector('.ref-send-btn.is-stop'),
      retryBtn: !!document.querySelector('.ref-msg-retry-btn'),
      userMessages: document.querySelectorAll('.ref-msg-user-rich').length,
      modelName: document.querySelector('.ref-model-name')?.textContent ?? '',
    }))()`).catch(() => null);
    // 新一轮回复完成
    const idle = await ctx.idle(ctx.thread, 150_000);
    // 重试后的消息列表
    const msgs = await ctx.messages(ctx.thread);
    // 末条回复文本
    const reply = ctx.lastText(msgs);
    ctx.assertH('H-W18-C07-RETRY', idle.ok && reply.length > 0 && !/拒绝连接|调用失败|连接中断/.test(reply), `len=${reply.length} reply=${reply.slice(0, 60)}`);
    ctx.evidence.w18c07 = {
      clickPath,
      modelRestored,
      threadShown,
      threadId: ctx.thread,
      domProbe: threadShown ? null : await probeThreadDom(ctx),
      userMsgsBefore,
      afterClick,
    };
    ctx.addCriteria('R1', '失败轮以失败态呈现并可重试；重试产生新一轮回复，内容与原意图一致（回执 RETRY-OK 或等价确认）');
    ctx.addCriteria('R2', '重试覆盖失败轮，不残留重复失败或空回复');
    return {};
  },
});

/** W18-C08 显式：点击用户消息进入内联编辑胶囊，改写后重发 */
const c08 = ex('W18-C08', exemptPair('纯 UI 机械操作无自然语言对照形态'), {
  timeoutMs: 360_000,
  async run(ctx) {
    // 首轮原消息（RPC 起轮，计 1 条用户消息）
    const first = await ctx.sendAndWait(ctx.thread, { text: 'W18-C08原始消息：只回复 OLD-OK' }, { timeoutMs: 120_000 });
    ctx.assertH('H-W18-C08-FIRST', first.idle.ok, `idle=${first.idle.ok}`);
    // 双路点击用户气泡进入内联编辑
    const editPath = await dualClick(ctx, '.ref-msg-slot--user .ref-msg-user', `Boolean(document.querySelector('.ref-capsule--inline-edit'))`);
    // 内联编辑胶囊出现
    const capsuleOk = await waitForJs(ctx, `document.querySelector('.ref-capsule--inline-edit')`, 8000);
    ctx.assertH('H-W18-C08-CAPSULE', capsuleOk, `capsule=${capsuleOk} path=${editPath}`);
    // 聚焦内联输入并全选原内容
    const focused = await ctx.cdp.evalJs(`(() => {
      // 页内内联输入框
      const el = document.querySelector('.ref-capsule--inline-edit .ref-composer-rich-input');
      if (!el) return false;
      el.focus();
      // 页内全选范围
      const range = document.createRange();
      range.selectNodeContents(el);
      // 页内选区对象
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      return true;
    })()`);
    // 覆写新内容（选区替换触发 React 段落状态更新）
    await ctx.cdp.insertText('W18-C08-EDITED 新消息：只回复 NEW-OK');
    // 双路点击内联发送
    const sendPath = await dualClick(ctx, '.ref-capsule--inline-edit .ref-send-btn', `!document.querySelector('.ref-capsule--inline-edit')`);
    // 重发后新一轮回复
    const idle = await ctx.idle(ctx.thread, 150_000);
    // 重发后的消息列表
    const msgs = await ctx.messages(ctx.thread);
    // 末条用户消息应为编辑后的新内容
    const lastUser = [...msgs].reverse().find((m) => m.role === 'user');
    // 末条回复文本
    const reply = ctx.lastText(msgs);
    ctx.assertH('H-W18-C08-EDITED', focused === true && String(lastUser?.content ?? '').includes('W18-C08-EDITED'), `user=${String(lastUser?.content ?? '').slice(0, 60)}`);
    ctx.assertH('H-W18-C08-REPLY', idle.ok && reply.length > 0, `len=${reply.length}`);
    ctx.evidence.w18c08 = { editPath, sendPath };
    ctx.addCriteria('R1', '内联编辑重发等价改写原消息：历史只保留编辑后的新消息，回复针对新内容');
    return {};
  },
});

/** 波次导出（后 4 用例，与 w18-ui.mjs 同 wave 聚合为 8） */
export default {
  wave: 'W18',
  title: 'UI 真实用户路径（CDP 点击级）',
  cases: [c05, c06, c07, c08],
};
