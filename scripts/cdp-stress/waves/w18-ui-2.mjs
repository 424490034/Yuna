/**
 * W18 真实用户路径（CDP 点击级，后半）：命令菜单键盘选择、消息区滚动、失败重试、内联编辑重发
 */
import { ex, exemptPair } from '../lib/defs.mjs';
import { sleep } from '../../cdp-e2e/lib.mjs';
import { dualClick, waitForJs, injectBaseURL, waitFailedAssistant, RETRY_VERIFY } from './w16-fault.mjs';
import { focusEl } from './w18-ui.mjs';

/** 下发一次完整按键（keyDown + keyUp） */
async function pressKey(ctx, key, vk) {
  await ctx.cdp.key('rawKeyDown', key, key, vk);
  await ctx.cdp.key('keyUp', key, key, vk);
}

/** W18-C05 显式：/ 打开命令菜单 → 键盘选中 compact → 回车采纳并发送 */
const c05 = ex('W18-C05', exemptPair('纯 UI 机械操作无自然语言对照形态'), {
  timeoutMs: 480_000,
  async run(ctx) {
    // 压缩命令重写历史（压缩卡不计、被压区间用户消息被替换），消息计数口径失真
    ctx.skipMsgCheck = true;
    // 先铺 3 轮上下文，让压缩有对象
    for (const text of ['介绍一下什么是事件循环', '再举一个生活中的例子', '一句话总结你的说法']) {
      await ctx.sendAndWait(ctx.thread, { text }, { timeoutMs: 150_000 });
    }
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
    // 等待压缩命令处理完成
    const idle = await ctx.idle(ctx.thread, 240_000);
    // 命令处理后的消息列表
    const msgs = await ctx.messages(ctx.thread);
    // 命令原样落库
    const landed = msgs.some((m) => m.role === 'user' && String(m.content).trim() === '/compact');
    // 压缩卡出现
    const compacted = msgs.some((m) => Boolean(m.meta?.compaction));
    ctx.assertH('H-W18-C05-LANDED', landed, `landed=${landed}`);
    ctx.assertH('H-W18-C05-COMPACT', idle.ok && compacted, `compacted=${compacted}`);
    ctx.evidence.w18c05 = { clickPath };
    ctx.addCriteria('R1', '键盘路径等价直发 /compact：出现压缩标记/摘要，摘要覆盖前几轮要点且口令类信息未被误删');
    return {};
  },
});

/** W18-C06 显式：上下滚动消息区与滚动跳转按钮，锚点消息可见且无渲染异常 */
const c06 = ex('W18-C06', exemptPair('纯 UI 机械操作无自然语言对照形态'), {
  timeoutMs: 420_000,
  async run(ctx) {
    // 植入锚点（供滚动后可见性核对）
    await ctx.plantAnchors(ctx.thread);
    // 追加超长内容撑出滚动区
    const filler = '滚动压测填充段落。'.repeat(600);
    await ctx.sendAndWait(ctx.thread, { text: `${filler}\n\n只回复 OK 两字` }, { timeoutMs: 180_000 });
    // 滚动容器存在
    const hasBox = await waitForJs(ctx, `document.querySelector('.ref-messages')`, 5000);
    // 滚到顶
    await ctx.cdp.evalJs(`(() => { const box = document.querySelector('.ref-messages'); if (!box) return null; box.scrollTop = 0; return box.scrollTop; })()`);
    await sleep(400);
    // 顶部滚动位置
    const topVal = await ctx.cdp.evalJs(`document.querySelector('.ref-messages')?.scrollTop ?? -1`);
    // 顶部锚点消息可见
    const anchorTop = await ctx.cdp.evalJs(`(document.querySelector('.ref-messages')?.textContent ?? '').includes('青花瓷42')`);
    ctx.assertH('H-W18-C06-TOP', hasBox && topVal === 0 && anchorTop === true, `top=${topVal} anchor=${anchorTop}`);
    // 滚动跳转按钮双路点击（判据：已回到可视底部）
    const jumpPath = await dualClick(ctx, '.ref-scroll-jump-btn', `(() => { const box = document.querySelector('.ref-messages'); if (!box) return false; return box.scrollTop + box.clientHeight >= box.scrollHeight - 40; })()`);
    // 底部滚动差值
    const bottomVal = await ctx.cdp.evalJs(`(() => { const box = document.querySelector('.ref-messages'); if (!box) return -1; return Math.round(box.scrollTop + box.clientHeight - box.scrollHeight); })()`);
    ctx.assertH('H-W18-C06-JUMP', jumpPath !== 'none' && Number(bottomVal) >= -40, `path=${jumpPath} delta=${bottomVal}`);
    // 时间线包裹层存在性（轮次足够时渲染）
    const hasTimeline = await ctx.cdp.evalJs(`Boolean(document.querySelector('.ref-chat-timeline-wrap'))`);
    ctx.evidence.w18c06 = { jumpPath, hasTimeline: Boolean(hasTimeline) };
    ctx.addCriteria('R1', '上下滚动与跳转后无渲染异常，锚点消息在滚动过程中可见可读');
    return {};
  },
});

/** W18-C07 显式：失败轮点击 ref-msg-retry-btn 重试（等价 W16-C05 的 UI 路径） */
const c07 = ex('W18-C07', exemptPair('纯 UI 机械操作无自然语言对照形态'), {
  timeoutMs: 360_000,
  async run(ctx) {
    // 注入坏端点制造失败轮（回调结束即恢复，保证重试可成功）
    await injectBaseURL(ctx, 'http://127.0.0.1:1/v1', async () => {
      await ctx.sendAndWait(ctx.thread, { text: '只回复 RETRY-OK 六个字符' }, { timeoutMs: 120_000 });
      // 失败态探测结果
      const broken = await waitFailedAssistant(ctx, ctx.thread, 90_000);
      ctx.assertH('H-W18-C07-FAIL-BEFORE', broken.failed !== null, `failed=${Boolean(broken.failed)}`);
    });
    // 重试按钮上屏
    const btnReady = await waitForJs(ctx, `document.querySelector('.ref-msg-retry-btn')`, 20000);
    ctx.assertH('H-W18-C07-BTN', btnReady, `retryBtn=${btnReady}`);
    // 双路点击重试（CDP）
    const clickPath = await dualClick(ctx, '.ref-msg-retry-btn', RETRY_VERIFY);
    // 新一轮回复完成
    const idle = await ctx.idle(ctx.thread, 150_000);
    // 重试后的消息列表
    const msgs = await ctx.messages(ctx.thread);
    // 末条回复文本
    const reply = ctx.lastText(msgs);
    ctx.assertH('H-W18-C07-RETRY', idle.ok && reply.length > 0, `len=${reply.length}`);
    ctx.evidence.w18c07 = { clickPath };
    ctx.addCriteria('R1', '点击重试产生新一轮回复，内容与原意图一致（回执 RETRY-OK 或等价确认）');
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
