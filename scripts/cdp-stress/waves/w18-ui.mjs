/**
 * W18 真实用户路径（CDP 点击级，前半）：输入框键入发送、停止、线程切换、拖放附件
 */
import { ex, exemptPair } from '../lib/defs.mjs';
import { sleep } from '../../cdp-e2e/lib.mjs';
import { dualClick, waitForJs } from './w16-fault.mjs';
import {
  MAIN_COMPOSER_SELECTOR,
  MAIN_SEND_BUTTON_SELECTOR,
  focusMainComposer,
  mainComposerExpr,
  sendViaVisibleComposer,
} from '../lib/composer.mjs';

/** 聚焦指定 contenteditable 输入元素（主输入框走统一可见性 helper） */
export async function focusEl(ctx, selector) {
  if (selector === '.ref-composer-rich-input' || selector === MAIN_COMPOSER_SELECTOR) {
    // 主输入框可见性统一走 composer helper（排除内联编辑胶囊）
    const path = await focusMainComposer(ctx, { selectAll: true });
    return path === 'ok';
  }
  return ctx.cdp.evalJs(`(() => {
    // 页内目标输入元素
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return false;
    el.focus();
    return document.activeElement === el || el.contains(document.activeElement);
  })()`);
}

/** 归一化侧栏标题（去掉等待态草稿前缀，便于精确比对） */
const THREAD_TITLE_NORMALIZE = `.replace(/^(草稿：|Draft: )/, '').trim()`;

/** 按标题精确匹配侧栏线程项并双路点击（临时标记保证选择器唯一） */
export async function clickThreadByTitle(ctx, title) {
  // 空标题无法唯一定位，直接判定缺失
  if (!title.trim()) {
    return 'missing';
  }
  // 打临时标记取唯一选择器（精确等值，避免同前缀标题误点）
  const selector = await ctx.cdp.evalJs(`(() => {
    document.querySelectorAll('[data-stress-hit]').forEach((el) => el.removeAttribute('data-stress-hit'));
    // 侧栏真实可点击行集合（onClick 挂在 button 上，容器点击无效）
    const rows = [...document.querySelectorAll('.ref-agent-thread-row')];
    // 标题精确命中的线程行
    const hit = rows.find((el) => {
      const raw = el.querySelector('.ref-agent-thread-row-title')?.textContent ?? '';
      return raw${THREAD_TITLE_NORMALIZE} === ${JSON.stringify(title.trim())};
    });
    if (!hit) return null;
    hit.scrollIntoView({ block: 'center' });
    hit.setAttribute('data-stress-hit', '1');
    return '.ref-agent-thread-row[data-stress-hit="1"]';
  })()`);
  if (!selector) {
    return 'missing';
  }
  // 激活态标题与目标标题精确一致才视为切换生效
  const verify = `((document.querySelector('.ref-agent-thread-item.is-active .ref-agent-thread-row-title')?.textContent ?? '')${THREAD_TITLE_NORMALIZE}) === ${JSON.stringify(title.trim())}`;
  return dualClick(ctx, selector, verify);
}

/**
 * 通过产品聚焦事件强制重载指定线程消息。
 * 托盘/其他窗口聚焦走同一事件入口；与侧栏点击同源，避免终态后视图停留在旧快照。
 */
export async function reloadThreadInRenderer(ctx, threadId) {
  await ctx.cdp.evalJs(`(() => {
    window.dispatchEvent(new CustomEvent('yuna-shell:focusThread', { detail: { threadId: ${JSON.stringify(String(threadId))} } }));
    return true;
  })()`).catch(() => false);
  // 等待一次消息回读与渲染落地（focus 处理器内部为异步 refresh + loadMessages）
  await sleep(1200);
}

/**
 * 确保渲染层展示目标线程：RPC 起轮的线程可能因窗口焦点漂移停在旧快照。
 * 依次尝试主进程选线程、侧栏按标题点击、聚焦事件强制回读；expectedNeedle 为空时只校验壳体与消息区。
 */
export async function ensureThreadShown(ctx, threadId, expectedNeedle = '', timeoutMs = 20_000) {
  // 目标线程标题（侧栏点击定位用；取不到则跳过点击）
  const list = await ctx.rpc.chat('threads:listLight', []).catch(() => null);
  const title = String((list?.threads ?? []).find((t) => t.id === threadId)?.title ?? '');
  await ctx.rpc.chat('threads:select', [threadId]).catch(() => undefined);
  if (title.trim()) {
    // 侧栏按标题点击（未命中时等侧栏刷新后重试一次）
    let path = await clickThreadByTitle(ctx, title);
    if (path === 'missing') {
      await sleep(1500);
      path = await clickThreadByTitle(ctx, title);
    }
  }
  await reloadThreadInRenderer(ctx, threadId);
  // 壳体判据：空会话可能尚未渲染 .ref-messages，主输入框或侧栏线程行存在即视为壳体存活
  const shellExpr = `Boolean(${mainComposerExpr()}) || Boolean(document.querySelector('.ref-agent-thread-row'))`;
  // 目标正文/壳体判据（needle 为空时不校验正文）
  const expr = expectedNeedle
    ? `(document.querySelector('.ref-messages')?.textContent ?? '').includes(${JSON.stringify(expectedNeedle)}) && ${shellExpr}`
    : shellExpr;
  return waitForJs(ctx, expr, timeoutMs);
}

/**
 * 等待线程消息落库并完成一轮（发前等空闲，避免 chat-in-flight 守卫丢掉输入）。
 * 发送成功后先确认用户消息真实落库，再等空闲，最后回读消息。
 */
export async function sendSettled(ctx, threadId, payload, opts = {}) {
  // 单轮空闲等待预算
  const idleTimeoutMs = opts.idleTimeoutMs ?? 120_000;
  // 发送重试总预算
  const overallMs = opts.overallMs ?? 240_000;
  // 用户消息落库核对前缀
  const needle = String(payload.text ?? '').slice(0, 12);
  // 发送重试截止时间
  const deadline = Date.now() + overallMs;
  // 最近一次发送响应
  let sendResp = null;
  // 最近一次空闲结果
  let idle = { ok: false, timedOut: true, pendingUnhandled: 0 };
  while (Date.now() < deadline) {
    // 发前先等空闲：上一轮未收尾时直接发送会命中 chat-in-flight
    const preIdle = await ctx.idle(threadId, Math.min(idleTimeoutMs, Math.max(5_000, deadline - Date.now())));
    if (!preIdle.ok) {
      idle = preIdle;
      break;
    }
    // 发送前的用户消息数（用于确认本条真实落库）
    const beforeCount = (await ctx.messages(threadId)).filter((m) => m.role === 'user').length;
    sendResp = await ctx.send(threadId, payload);
    // 非占线错误直接交回调用方判定
    if (sendResp.ok !== true && sendResp.error !== 'chat-in-flight' && sendResp.code !== 'chat-in-flight') {
      return { sendResp, idle, messages: await ctx.messages(threadId), lastAssistant: null };
    }
    if (sendResp.ok === true) {
      // 用户消息落库探测（落库即证明本轮进入真实发送链）
      let landed = false;
      // 落库探测截止时间
      const landDeadline = Date.now() + 15_000;
      while (Date.now() < landDeadline) {
        // 当前线程消息
        const msgs = await ctx.messages(threadId);
        // 当前用户消息
        const userMsgs = msgs.filter((m) => m.role === 'user');
        // 最新一条用户消息
        const latest = String(userMsgs[userMsgs.length - 1]?.content ?? '');
        if (userMsgs.length > beforeCount && (!needle || latest.includes(needle))) {
          landed = true;
          break;
        }
        await sleep(500);
      }
      if (landed) {
        idle = await ctx.idle(threadId, Math.min(idleTimeoutMs, Math.max(5_000, deadline - Date.now())));
        // 本轮结束后的消息快照
        const messages = await ctx.messages(threadId);
        // 末条助手消息
        const lastAssistant = [...messages].reverse().find((m) => m.role === 'assistant') ?? null;
        return { sendResp, idle, messages, lastAssistant };
      }
    }
    // 占线或落库超时：短暂等待后重试（不丢弃输入）
    await sleep(1_500);
  }
  return { sendResp, idle, messages: await ctx.messages(threadId), lastAssistant: null };
}

/** 等待消息区出现指定标记；DOM 停留旧快照时用聚焦事件强制重载后再等（最多两轮兜底） */
async function waitThreadMarkShown(ctx, threadId, mark, timeoutMs) {
  // 消息区正文包含标记
  const expr = `document.querySelector('.ref-messages')?.textContent.includes(${JSON.stringify(mark)})`;
  if (await waitForJs(ctx, expr, timeoutMs)) {
    return true;
  }
  // 强制回读目标线程消息（焦点事件重载；IPC 与提交竞态时再补一轮）
  for (let attempt = 0; attempt < 2; attempt += 1) {
    await reloadThreadInRenderer(ctx, threadId);
    if (await waitForJs(ctx, expr, timeoutMs)) {
      return true;
    }
  }
  return false;
}

/** 等待持久化压缩卡出现（/compact 为异步执行，不能以空闲结果代替落库完成） */
export async function waitCompactionCard(ctx, threadId, timeoutMs) {
  // 轮询截止时间
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    // 当前线程消息
    const msgs = await ctx.messages(threadId).catch(() => []);
    // 最近一条压缩卡
    const card = [...msgs].reverse().find((m) => Boolean(m.meta?.compaction)) ?? null;
    if (card) {
      return { card, messages: msgs };
    }
    await sleep(1_500);
  }
  return { card: null, messages: await ctx.messages(threadId).catch(() => []) };
}

/** W18-C01 显式：CDP 聚焦输入框 → 键盘逐字输入 → 点击发送 */
const c01 = ex('W18-C01', exemptPair('纯 UI 机械操作无自然语言对照形态'), {
  timeoutMs: 300_000,
  async run(ctx) {
    // 期望经 UI 落 1 条用户消息
    ctx.expectedUserMessages = 1;
    // 待逐字键入的指令
    const typed = '请只回复 UI-SEND-OK 六个字符';
    // 先确保目标线程在渲染层上屏（避免白屏/旧快照导致 composer 不可见）
    const shown = await ensureThreadShown(ctx, ctx.thread, '', 20_000);
    ctx.assertH('H-W18-C01-SHELL', shown, `threadShown=${shown}`);
    // 聚焦输入框
    const focused = await focusEl(ctx, '.ref-composer-rich-input');
    ctx.assertH('H-W18-C01-FOCUS', focused === true, `focused=${focused}`);
    // 键盘逐字输入
    for (const ch of typed) {
      await ctx.cdp.insertText(ch);
    }
    // 草稿回读
    const draft = await ctx.cdp.evalJs(`(${mainComposerExpr()})?.textContent ?? ''`);
    ctx.assertH('H-W18-C01-DRAFT', draft.includes('UI-SEND-OK'), `draft=${draft.slice(0, 60)}`);
    // 双路点击发送（草稿清空为生效判据）
    const clickPath = await dualClick(ctx, MAIN_SEND_BUTTON_SELECTOR, `!(${mainComposerExpr()})?.textContent?.trim()`);
    // 用户消息上屏
    const onScreen = await waitForJs(ctx, `document.querySelector('.ref-msg-user-rich')`, 15000);
    ctx.assertH('H-W18-C01-SCREEN', onScreen, `onScreen=${onScreen}`);
    // 回复完成
    const idle = await ctx.idle(ctx.thread, 120_000);
    // 本轮回复文本
    const reply = ctx.lastText(await ctx.messages(ctx.thread));
    ctx.assertH('H-W18-C01-REPLY', idle.ok && reply.length > 0, `len=${reply.length}`);
    ctx.evidence.w18c01 = { clickPath };
    ctx.addCriteria('R1', 'UI 路径发送与 RPC 发送行为一致：消息上屏且回复与指令相关');
    return {};
  },
});

/** W18-C02 显式：流式中点击停止按钮，出现终止标记并可继续发送 */
const c02 = ex('W18-C02', exemptPair('纯 UI 机械操作无自然语言对照形态'), {
  timeoutMs: 360_000,
  async run(ctx) {
    // 长任务经 UI 发送 + 续聊各落 1 条用户消息
    ctx.expectedUserMessages = 2;
    // 先确保目标线程上屏，再走真实 composer 发送
    const shown = await ensureThreadShown(ctx, ctx.thread, '', 20_000);
    ctx.assertH('H-W18-C02-SHELL', shown, `threadShown=${shown}`);
    // 发起长任务（起轮与停止动作均走真实 UI）
    const sendPath = await sendViaVisibleComposer(ctx, '写一篇八百字的长文介绍流式渲染');
    ctx.assertH('H-W18-C02-SEND', !['none', 'no-shell', 'no-composer', 'no-focus', 'no-draft', 'send-disabled'].includes(sendPath), `path=${sendPath}`);
    // 等待停止态出现
    const stopReady = await waitForJs(ctx, `document.querySelector(${JSON.stringify(MAIN_SEND_BUTTON_SELECTOR)})?.classList.contains('is-stop')`, 20000);
    ctx.assertH('H-W18-C02-STOP-READY', stopReady, `stop=${stopReady}`);
    // 双路点击停止
    const clickPath = await dualClick(ctx, MAIN_SEND_BUTTON_SELECTOR, `!document.querySelector(${JSON.stringify(MAIN_SEND_BUTTON_SELECTOR)})?.classList.contains('is-stop')`);
    // 先等中止轮真正收尾（终态事件落库后中止状态才可读）
    const stopIdle = await ctx.idle(ctx.thread, 90_000);
    ctx.assertH('H-W18-C02-IDLE', stopIdle.ok, `idle=${stopIdle.ok}`);
    // 持久化中止态（真实终态证据）
    const readAborted = async () => {
      // 当前线程消息
      const msgs = await ctx.messages(ctx.thread);
      return [...msgs].reverse().find((m) => m.role === 'assistant' && m.status === 'aborted') ?? null;
    };
    // 中止状态落库截止时间（空闲登记与终态落库存在先后差）
    const abortedDeadline = Date.now() + 30_000;
    // 首次读取的持久化中止消息
    let abortedState = await readAborted();
    while (!abortedState && Date.now() < abortedDeadline) {
      await sleep(1_000);
      abortedState = await readAborted();
    }
    // 中止标记上屏
    let aborted = await waitForJs(ctx, `document.querySelector('.ref-msg-aborted-tag')`, 10_000);
    if (!aborted) {
      // done 后回读可能停在旧快照：用产品聚焦事件重载后再断言
      await reloadThreadInRenderer(ctx, ctx.thread);
      aborted = await waitForJs(ctx, `document.querySelector('.ref-msg-aborted-tag')`, 10_000);
      abortedState = await readAborted();
    }
    ctx.assertH('H-W18-C02-ABORTED', aborted, `abortedTag=${aborted} status=${abortedState ? 'aborted' : 'none'} click=${clickPath}`);
    // 终止后可继续发送（先等空闲再发，规避 chat-in-flight）
    const r = await sendSettled(ctx, ctx.thread, { text: '只回复 OK 两字' }, { idleTimeoutMs: 120_000 });
    ctx.assertH('H-W18-C02-CONTINUE', r.sendResp.ok === true && r.idle.ok && ctx.lastText(r.messages).length > 0, `ok=${r.sendResp.ok}`);
    ctx.evidence.w18c02 = { sendPath, clickPath };
    ctx.addCriteria('R1', '中止轮以 aborted 状态收尾并保留终止标记，无残留编造正文；随后发送仍能正常回复');
    return {};
  },
});

/** W18-C03 显式：侧栏线程项切换 ×3，各线程历史正确加载无串台 */
const c03 = ex('W18-C03', exemptPair('纯 UI 机械操作无自然语言对照形态'), {
  timeoutMs: 600_000,
  async run(ctx) {
    // 三只线程与各自唯一标记
    const tids = [ctx.thread, await ctx.createThread('A'), await ctx.createThread('B')];
    // 三线程唯一标记
    const marks = ['W18C03-MARK-A', 'W18C03-MARK-B', 'W18C03-MARK-C'];
    // 逐线程留一条带标记的消息（缩短 seed 文案，发前等空闲，落库后再继续）
    for (let i = 0; i < tids.length; i += 1) {
      const seeded = await sendSettled(ctx, tids[i], { text: `请只回复 ${marks[i]}` }, { idleTimeoutMs: 90_000, overallMs: 150_000 });
      ctx.assertH(`H-W18-C03-SEED-${i}`, seeded.sendResp.ok === true && seeded.idle.ok, `ok=${seeded.sendResp.ok} idle=${seeded.idle.ok}`);
    }
    // 列表取回真实标题（UI 按标题定位线程项；标题落库可能滞后，轮询补齐）
    let titleById = new Map();
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const list = await ctx.rpc.chat('threads:listLight', []);
      titleById = new Map((list.threads ?? []).map((t) => [t.id, t.title]));
      if (tids.every((tid) => String(titleById.get(tid) ?? '').trim().length > 0)) {
        break;
      }
      await sleep(1000);
    }
    // 三只线程均取到非空标题才谈得上按标题点击
    ctx.assertH('H-W18-C03-TITLE', tids.every((tid) => String(titleById.get(tid) ?? '').trim().length > 0), JSON.stringify(tids.map((tid) => titleById.get(tid) ?? '')));
    // 切换顺序：先离开当前线程再回来，保证三次都是真实切换
    const order = [1, 0, 2];
    // 切换结果清单
    const results = [];
    for (const i of order) {
      // 目标线程标题
      const title = String(titleById.get(tids[i]) ?? '');
      // 双路点击结果（未命中则等侧栏刷新后重试一次）
      let clickPath = await clickThreadByTitle(ctx, title);
      if (clickPath === 'missing') {
        await sleep(1500);
        clickPath = await clickThreadByTitle(ctx, title);
      }
      // 目标标记是否在消息区呈现（停旧快照时聚焦重载兜底）
      const shown = await waitThreadMarkShown(ctx, tids[i], marks[i], 20_000);
      // 激活态标题（去掉草稿前缀后精确比对）
      const activeTitle = await ctx.cdp.evalJs(`((document.querySelector('.ref-agent-thread-item.is-active .ref-agent-thread-row-title')?.textContent ?? '').replace(/^(草稿：|Draft: )/, '').trim())`);
      results.push({ i, clickPath, activeOk: String(activeTitle) === title.trim(), shown });
    }
    ctx.assertH('H-W18-C03-SWITCH', results.every((r) => r.activeOk && r.shown), JSON.stringify(results));
    // info 线程切换机械证据：标题、点击路径、激活态与目标标记上屏结果
    ctx.evidence.w18c03 = { tids, marks, results };
    // 三线程一并纳入评审（覆盖三处发送计数）
    ctx.judgeThreads = tids;
    ctx.addCriteria('R1', '每次切换后消息区只呈现目标线程的标记内容，无串台交叉');
    ctx.addCriteria('R2', '三次切换均命中真实线程项，未出现空面板或错位加载');
    return {};
  },
});

/** W18-C04 显式：拖放文件到聊天拖放区，附件 chip 出现且引用路径正确 */
const c04 = ex('W18-C04', exemptPair('纯 UI 机械操作无自然语言对照形态'), {
  timeoutMs: 300_000,
  async run(ctx) {
    // 期望拖放 + 发送落 1 条用户消息
    ctx.expectedUserMessages = 1;
    // 先确保目标线程与主 composer 上屏
    const shown = await ensureThreadShown(ctx, ctx.thread, '', 20_000);
    ctx.assertH('H-W18-C04-SHELL', shown, `threadShown=${shown}`);
    // 先键入明确指令：仅验证发送链路，不触发附件读取（避免模型对虚拟引用反复重试）
    const instruction = '这条消息仅验证附件随消息发送：不要读取或打开附件，不要调用任何工具，直接只回复 ATTACH-CHIP-OK';
    await focusEl(ctx, '.ref-composer-rich-input');
    await ctx.cdp.insertText(instruction);
    // 草稿回读（指令未落位时补敲一次）
    let draftText = String(await ctx.cdp.evalJs(`(${mainComposerExpr()})?.textContent ?? ''`));
    if (!draftText.includes('ATTACH-CHIP-OK')) {
      await ctx.cdp.insertText(instruction);
      draftText = String(await ctx.cdp.evalJs(`(${mainComposerExpr()})?.textContent ?? ''`));
    }
    ctx.assertH('H-W18-C04-INSTRUCTION', draftText.includes('ATTACH-CHIP-OK'), `draft=${draftText.slice(-80)}`);
    // 合成 drag/drop 事件（DataTransfer 携带真实文件内容）
    const fired = await ctx.cdp.evalJs(`(() => {
      // 页内拖放区
      const zone = document.querySelector('.ref-chat-drop-zone');
      if (!zone) return 'no-zone';
      // 页内数据传输对象
      const dt = new DataTransfer();
      dt.items.add(new File(['stress-drop-content-7749\\n'], 'w18-drop.md', { type: 'text/markdown' }));
      // 页内事件派发器
      const emit = (type) => {
        // 可携带 dataTransfer 的拖放事件
        let ev = new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt });
        if (ev.dataTransfer !== dt) {
          ev = new DragEvent(type, { bubbles: true, cancelable: true });
          Object.defineProperty(ev, 'dataTransfer', { value: dt });
        }
        zone.dispatchEvent(ev);
      };
      emit('dragenter');
      emit('dragover');
      emit('drop');
      return 'fired';
    })()`);
    // 附件 chip 出现在输入框
    const chipOk = await waitForJs(ctx, `(${mainComposerExpr()})?.querySelector('.ref-inline-file-chip')`, 15000);
    // chip 显示名
    const chipName = await ctx.cdp.evalJs(`(${mainComposerExpr()})?.querySelector('.ref-inline-file-chip-name')?.textContent ?? ''`);
    // chip 承载的虚拟引用路径（附件目录前缀 + 落盘文件名）
    const composerPath = String(
      await ctx.cdp.evalJs(`(${mainComposerExpr()})?.querySelector('.ref-inline-file-chip')?.getAttribute('title') ?? ''`),
    );
    // info 输入框 chip 可能在上传落盘瞬间被消耗；以 drop 事件与消息侧 chip 路径为最终判据
    ctx.assertH('H-W18-C04-CHIP', fired === 'fired', `fired=${fired} composerChip=${chipOk} name=${chipName}`);
    // 带附件发送，让引用路径进入转录
    const clickPath = await dualClick(ctx, MAIN_SEND_BUTTON_SELECTOR, `!(${mainComposerExpr()})?.querySelector('.ref-inline-file-chip')`);
    // 附件 chip 跟随消息上屏
    const onMsg = await waitForJs(ctx, `document.querySelector('.ref-msg-user-rich .ref-inline-file-chip')`, 15000);
    // 等待结束后的空闲结果（明确禁读后仍留出模型确认预算）
    const idle = await ctx.idle(ctx.thread, 120_000);
    ctx.assertH('H-W18-C04-SENT', onMsg && idle.ok, `chipOnMsg=${onMsg} idle=${idle.ok}`);
    // 消息内附件的虚拟引用路径（rail 路由前缀 + 落盘文件名）
    const msgPath = String(
      await ctx.cdp.evalJs(`document.querySelector('.ref-msg-user-rich .ref-inline-file-chip')?.getAttribute('title') ?? ''`),
    );
    // 虚拟引用必须由产品附件目录前缀承载，文件名与拖入文件一致（不虚构工作区路径）
    ctx.assertH('H-W18-C04-PATH', msgPath.startsWith('.yuna/ide-attachments/') && /w18-drop\.md$/.test(msgPath), `path=${msgPath}`);
    ctx.evidence.w18c04 = { clickPath, chipName: String(chipName), composerPath, msgPath };
    ctx.addCriteria('R1', '拖放后附件 chip 随消息发出，引用为产品附件目录的虚拟路径（.yuna/ide-attachments/ 前缀，由应用路由到附件存储目录，不要求工作区内存在同名文件），文件名与拖入文件一致');
    return {};
  },
});

/** 波次导出（前 4 用例，后 4 用例见 w18-ui-2.mjs，按 wave 聚合） */
export default {
  wave: 'W18',
  title: 'UI 真实用户路径（CDP 点击级）',
  cases: [c01, c02, c03, c04],
};
