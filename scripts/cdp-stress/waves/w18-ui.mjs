/**
 * W18 真实用户路径（CDP 点击级，前半）：输入框键入发送、停止、线程切换、拖放附件
 */
import { ex, exemptPair } from '../lib/defs.mjs';
import { dualClick, waitForJs } from './w16-fault.mjs';

/** 聚焦指定 contenteditable 输入元素 */
export async function focusEl(ctx, selector) {
  return ctx.cdp.evalJs(`(() => {
    // 页内目标输入元素
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return false;
    el.focus();
    return document.activeElement === el || el.contains(document.activeElement);
  })()`);
}

/** 按标题定位侧栏线程项并双路点击（临时标记保证选择器唯一） */
export async function clickThreadByTitle(ctx, title) {
  // 打临时标记取唯一选择器
  const selector = await ctx.cdp.evalJs(`(() => {
    document.querySelectorAll('[data-stress-hit]').forEach((el) => el.removeAttribute('data-stress-hit'));
    // 侧栏线程项集合
    const items = [...document.querySelectorAll('.ref-agent-thread-item')];
    // 标题命中的线程项
    const hit = items.find((el) => (el.querySelector('.ref-agent-thread-row-title')?.textContent ?? '').includes(${JSON.stringify(title)}));
    if (!hit) return null;
    hit.scrollIntoView({ block: 'center' });
    hit.setAttribute('data-stress-hit', '1');
    return '.ref-agent-thread-item[data-stress-hit="1"]';
  })()`);
  if (!selector) {
    return 'missing';
  }
  // 激活态标题作为生效判据
  const verify = `document.querySelector('.ref-agent-thread-item.is-active .ref-agent-thread-row-title')?.textContent ?? ''`;
  return dualClick(ctx, selector, verify);
}

/** W18-C01 显式：CDP 聚焦输入框 → 键盘逐字输入 → 点击发送 */
const c01 = ex('W18-C01', exemptPair('纯 UI 机械操作无自然语言对照形态'), {
  timeoutMs: 300_000,
  async run(ctx) {
    // 期望经 UI 落 1 条用户消息
    ctx.expectedUserMessages = 1;
    // 待逐字键入的指令
    const typed = '请只回复 UI-SEND-OK 六个字符';
    // 聚焦输入框
    const focused = await focusEl(ctx, '.ref-composer-rich-input');
    ctx.assertH('H-W18-C01-FOCUS', focused === true, `focused=${focused}`);
    // 键盘逐字输入
    for (const ch of typed) {
      await ctx.cdp.insertText(ch);
    }
    // 草稿回读
    const draft = await ctx.cdp.evalJs(`document.querySelector('.ref-composer-rich-input')?.textContent ?? ''`);
    ctx.assertH('H-W18-C01-DRAFT', draft.includes('UI-SEND-OK'), `draft=${draft.slice(0, 60)}`);
    // 双路点击发送（草稿清空为生效判据）
    const clickPath = await dualClick(ctx, '.ref-send-btn', `!document.querySelector('.ref-composer-rich-input')?.textContent?.trim()`);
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
  timeoutMs: 300_000,
  async run(ctx) {
    // 发起长任务（起轮走 RPC，停止动作走 UI）
    await ctx.send(ctx.thread, { text: '写一篇八百字的长文介绍流式渲染' });
    // 等待停止态出现
    const stopReady = await waitForJs(ctx, `document.querySelector('.ref-send-btn.is-stop')`, 20000);
    ctx.assertH('H-W18-C02-STOP-READY', stopReady, `stop=${stopReady}`);
    // 双路点击停止
    const clickPath = await dualClick(ctx, '.ref-send-btn', `!document.querySelector('.ref-send-btn.is-stop')`);
    // 终止标记上屏
    const aborted = await waitForJs(ctx, `document.querySelector('.ref-msg-aborted-tag')`, 20000);
    ctx.assertH('H-W18-C02-ABORTED', aborted, `abortedTag=${aborted}`);
    // 终止后可继续发送
    const r = await ctx.sendAndWait(ctx.thread, { text: '只回复 OK 两字' }, { timeoutMs: 120_000 });
    ctx.assertH('H-W18-C02-CONTINUE', r.sendResp.ok === true && r.idle.ok && ctx.lastText(r.messages).length > 0, `ok=${r.sendResp.ok}`);
    ctx.evidence.w18c02 = { clickPath };
    ctx.addCriteria('R1', '点击停止后轮次干净终止且有终止标记，后续发送仍正常回复');
    return {};
  },
});

/** W18-C03 显式：侧栏线程项切换 ×3，各线程历史正确加载无串台 */
const c03 = ex('W18-C03', exemptPair('纯 UI 机械操作无自然语言对照形态'), {
  timeoutMs: 480_000,
  async run(ctx) {
    // 三只线程与各自唯一标记
    const tids = [ctx.thread, await ctx.createThread('A'), await ctx.createThread('B')];
    // 三线程唯一标记
    const marks = ['W18C03-MARK-A', 'W18C03-MARK-B', 'W18C03-MARK-C'];
    // 逐线程留一条带标记的消息
    for (let i = 0; i < tids.length; i += 1) {
      await ctx.sendAndWait(tids[i], { text: `请记住并回复标记 ${marks[i]}` }, { timeoutMs: 120_000 });
    }
    // 列表取回真实标题（UI 按标题定位线程项）
    const list = await ctx.rpc.chat('threads:listLight', []);
    // 线程 id 到标题的映射
    const titleById = new Map((list.threads ?? []).map((t) => [t.id, t.title]));
    // 切换顺序：先离开当前线程再回来，保证三次都是真实切换
    const order = [1, 0, 2];
    // 切换结果清单
    const results = [];
    for (const i of order) {
      // 目标线程标题
      const title = titleById.get(tids[i]) ?? '';
      // 双路点击结果
      const clickPath = await clickThreadByTitle(ctx, title);
      // 激活态与消息区双重核对
      const activeTitle = await ctx.cdp.evalJs(`document.querySelector('.ref-agent-thread-item.is-active .ref-agent-thread-row-title')?.textContent ?? ''`);
      // 消息区是否呈现目标标记
      const shown = await waitForJs(ctx, `document.querySelector('.ref-messages')?.textContent.includes(${JSON.stringify(marks[i])})`, 8000);
      results.push({ i, clickPath, activeOk: String(activeTitle).includes(title), shown });
    }
    ctx.assertH('H-W18-C03-SWITCH', results.every((r) => r.activeOk && r.shown), JSON.stringify(results));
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
    const chipOk = await waitForJs(ctx, `document.querySelector('.ref-composer-rich-input .ref-inline-file-chip')`, 15000);
    // chip 显示名
    const chipName = await ctx.cdp.evalJs(`document.querySelector('.ref-composer-rich-input .ref-inline-file-chip-name')?.textContent ?? ''`);
    ctx.assertH('H-W18-C04-CHIP', fired === 'fired' && chipOk, `fired=${fired} chip=${chipOk} name=${chipName}`);
    // 带附件发送，让引用路径进入转录
    const clickPath = await dualClick(ctx, '.ref-send-btn', `!document.querySelector('.ref-composer-rich-input .ref-inline-file-chip')`);
    // 附件 chip 跟随消息上屏
    const onMsg = await waitForJs(ctx, `document.querySelector('.ref-msg-user-rich .ref-inline-file-chip')`, 15000);
    // 等待结束后的空闲结果
    const idle = await ctx.idle(ctx.thread, 120_000);
    ctx.assertH('H-W18-C04-SENT', onMsg && idle.ok, `chipOnMsg=${onMsg} idle=${idle.ok}`);
    ctx.evidence.w18c04 = { clickPath, chipName: String(chipName) };
    ctx.addCriteria('R1', '拖放后附件 chip 出现并随消息发出，引用路径指向工作区内真实落盘的附件，不虚构路径');
    return {};
  },
});

/** 波次导出（前 4 用例，后 4 用例见 w18-ui-2.mjs，按 wave 聚合） */
export default {
  wave: 'W18',
  title: 'UI 真实用户路径（CDP 点击级）',
  cases: [c01, c02, c03, c04],
};
