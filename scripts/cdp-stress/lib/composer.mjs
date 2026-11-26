/**
 * 作曲家（composer）公共能力：主输入框可见性、壳体存活、发送键状态、点击发送与页面异常取证。
 * 统一使用真实布局（getClientRects）判断可见性，避免 offsetParent 在窗口裁剪场景下失真。
 */
import { sleep } from '../../cdp-e2e/lib.mjs';

/** 主输入胶囊选择器（排除消息内联编辑胶囊，内联态会同时存在两个 composer） */
export const MAIN_CAPSULE_SELECTOR = '.ref-capsule:not(.ref-capsule--inline-edit)';

/** 主输入富文本框选择器 */
export const MAIN_COMPOSER_SELECTOR = `${MAIN_CAPSULE_SELECTOR} .ref-composer-rich-input`;

/** 消息内联编辑富文本框选择器 */
export const INLINE_COMPOSER_SELECTOR = '.ref-capsule--inline-edit .ref-composer-rich-input';

/** 主发送键选择器（优先 data-role，避免命中内联胶囊的发送键） */
export const MAIN_SEND_BUTTON_SELECTOR = `${MAIN_CAPSULE_SELECTOR} [data-role="composer-send-btn"]`;

/** 内联编辑发送键选择器 */
export const INLINE_SEND_BUTTON_SELECTOR = '.ref-capsule--inline-edit [data-role="composer-send-btn"]';

/** 生成“取首个真实可见元素”的页内表达式（getClientRects 为空表示未参与布局） */
export function visibleElementExpr(selector) {
  return `(() => {
    // 候选元素集合
    const list = [...document.querySelectorAll(${JSON.stringify(selector)})];
    return list.find((node) => node.getClientRects().length > 0) ?? null;
  })()`;
}

/** 主输入框可见元素表达式 */
export function mainComposerExpr() {
  return visibleElementExpr(MAIN_COMPOSER_SELECTOR);
}

/** 主发送键可见元素表达式 */
export function mainSendButtonExpr() {
  return visibleElementExpr(MAIN_SEND_BUTTON_SELECTOR);
}

/** 轮询页内表达式为真 */
export async function pollExpr(ctx, expr, timeoutMs, stepMs = 500) {
  // 轮询截止时间
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    // 当前表达式取值
    const ok = await ctx.cdp.evalJs(`Boolean(${expr})`).catch(() => false);
    if (ok) {
      return true;
    }
    await sleep(stepMs);
  }
  return false;
}

/** 读取壳体存活状态（侧栏/输入框任一存在即视为壳未白屏） */
export async function readShellState(ctx) {
  return ctx.cdp.evalJs(`(() => ({
    alive: Boolean(document.querySelector('.ref-agent-thread-row') || document.querySelector(${JSON.stringify(MAIN_COMPOSER_SELECTOR)})),
    composer: Boolean(${mainComposerExpr()}),
    rows: document.querySelectorAll('.ref-agent-thread-row').length,
    errorBoundary: Boolean(document.querySelector('.ref-app-error-boundary')),
  }))()`).catch(() => null);
}

/** 等待壳体存活（白屏巡检用） */
export async function waitForShell(ctx, timeoutMs = 20_000) {
  return pollExpr(
    ctx,
    `Boolean(document.querySelector('.ref-agent-thread-row') || ${mainComposerExpr()})`,
    timeoutMs,
  );
}

/**
 * 聚焦主输入框（默认全选残留草稿）。
 * @returns {'ok'|'no-composer'|'no-focus'}
 */
export async function focusMainComposer(ctx, opts = {}) {
  // 是否全选已有内容
  const selectAll = opts.selectAll !== false;
  // 先等输入框挂载，避免首帧误判
  const ready = await pollExpr(ctx, `Boolean(${mainComposerExpr()})`, opts.timeoutMs ?? 20_000);
  if (!ready) {
    return 'no-composer';
  }
  // 页内聚焦并可选全选
  const result = await ctx.cdp.evalJs(`(() => {
    // 可见主输入框
    const el = ${mainComposerExpr()};
    if (!el) return 'no-composer';
    el.focus();
    if (${selectAll ? 'true' : 'false'}) {
      // 页内选区对象
      const range = document.createRange();
      range.selectNodeContents(el);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
    }
    return document.activeElement === el || el.contains(document.activeElement) ? 'ok' : 'no-focus';
  })()`).catch(() => 'no-focus');
  return result === 'ok' ? 'ok' : String(result);
}

/** 读取主输入框纯文本内容 */
export async function readMainComposerText(ctx) {
  return String((await ctx.cdp.evalJs(`(${mainComposerExpr()})?.textContent ?? ''`).catch(() => '')) ?? '');
}

/** 等待主输入框草稿包含指定片段（键盘输入落位判据） */
export async function waitMainDraftIncludes(ctx, needle, timeoutMs = 5000) {
  return pollExpr(
    ctx,
    `(${mainComposerExpr()})?.textContent?.includes(${JSON.stringify(String(needle))})`,
    timeoutMs,
  );
}

/** 读取主发送键状态（存在/可用/停止态/停止中） */
export async function readSendState(ctx) {
  return ctx.cdp.evalJs(`(() => {
    // 可见主发送键
    const btn = ${mainSendButtonExpr()};
    if (!btn) return { exists: false, enabled: false, stop: false, pending: false };
    return {
      exists: true,
      enabled: btn.disabled !== true,
      stop: btn.classList.contains('is-stop'),
      pending: btn.classList.contains('is-stopping'),
    };
  })()`).catch(() => ({ exists: false, enabled: false, stop: false, pending: false }));
}

/** 等待主发送键处于可发送态（存在、未禁用、非停止态） */
export async function waitSendEnabled(ctx, timeoutMs = 15_000) {
  return pollExpr(
    ctx,
    `(() => {
      // 可见主发送键
      const btn = ${mainSendButtonExpr()};
      return Boolean(btn) && btn.disabled !== true && !btn.classList.contains('is-stop');
    })()`,
    timeoutMs,
  );
}

/**
 * 点击主发送键（原生 click 优先，未生效再走真实坐标点击）。
 * @returns {'el.click'|'dispatchMouseEvent'|'none'|'disabled'}
 */
export async function clickMainSend(ctx, verifyJs, waitMs = 500) {
  // 点击前发送键状态
  const state = await readSendState(ctx);
  if (!state.exists || !state.enabled) {
    return 'disabled';
  }
  // 点击前基线读数
  const before = await ctx.cdp.evalJs(verifyJs).catch(() => null);
  await ctx.cdp.evalJs(`(${mainSendButtonExpr()})?.click?.()`).catch(() => undefined);
  await sleep(waitMs);
  // 原生路径生效判据
  const afterNative = await ctx.cdp.evalJs(verifyJs).catch(() => null);
  if (afterNative !== before) {
    return 'el.click';
  }
  await ctx.cdp.click(MAIN_SEND_BUTTON_SELECTOR).catch(() => false);
  await sleep(waitMs);
  // 坐标兜底生效判据
  const afterXy = await ctx.cdp.evalJs(verifyJs).catch(() => null);
  return afterXy !== before ? 'dispatchMouseEvent' : 'none';
}

/**
 * 通过可见主 composer 输入文本并发送。
 * @returns {'el.click'|'dispatchMouseEvent'|'no-shell'|'no-composer'|'no-focus'|'no-draft'|'send-disabled'|'none'}
 */
export async function sendViaVisibleComposer(ctx, text, opts = {}) {
  // 壳体存活校验
  const alive = await waitForShell(ctx, opts.timeoutMs ?? 20_000);
  if (!alive) {
    return 'no-shell';
  }
  // 聚焦可见主输入框（全选残留草稿）
  const focusPath = await focusMainComposer(ctx, { selectAll: true, timeoutMs: opts.timeoutMs ?? 20_000 });
  if (focusPath !== 'ok') {
    return focusPath === 'no-composer' ? 'no-composer' : 'no-focus';
  }
  // 键盘逐字输入（触发 React 段落状态更新）
  for (const ch of text) {
    await ctx.cdp.insertText(ch);
  }
  // 草稿回读：未落位则补敲一次
  let draftOk = await waitMainDraftIncludes(ctx, text.slice(0, Math.min(8, text.length)), 5000);
  if (!draftOk) {
    for (const ch of text) {
      await ctx.cdp.insertText(ch);
    }
    draftOk = await waitMainDraftIncludes(ctx, text.slice(0, Math.min(8, text.length)), 5000);
  }
  if (!draftOk) {
    return 'no-draft';
  }
  // 发送键必须可用（禁用说明模型/草稿门控未就绪）
  const sendReady = await waitSendEnabled(ctx, opts.sendTimeoutMs ?? 10_000);
  if (!sendReady) {
    return 'send-disabled';
  }
  // 发送生效判据：草稿清空或进入停止态
  return clickMainSend(
    ctx,
    `!(${mainComposerExpr()})?.textContent?.trim() || Boolean(${mainSendButtonExpr()}?.classList.contains('is-stop'))`,
  );
}

/** 读取页面未捕获异常原文（只读，不清零异常计数，避免干扰 H-NO-CRASH） */
export function collectPageErrors(ctx) {
  if (typeof ctx.cdp?.peekExceptions !== 'function') {
    return [];
  }
  return ctx.cdp.peekExceptions().map((item) => ({
    at: item.at,
    text: item.text,
    description: item.description,
    stack: item.stack,
  }));
}
