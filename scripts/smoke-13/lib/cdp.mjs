// 13 步升级冒烟：CDP 页面执行、就绪等待、截图与控制台取证
import fs from 'node:fs';
import path from 'node:path';
import { poll, tailText } from './util.mjs';

/**
 * 执行页面表达式
 * @param {object} cdp CDP 会话
 * @param {string} expression 表达式
 * @param {number} [timeoutMs] 超时
 */
export async function evaluate(cdp, expression, timeoutMs = 30_000) {
  // CDP 调用结果
  const result = await cdp.call(
    'Runtime.evaluate',
    { expression, returnByValue: true, awaitPromise: true },
    timeoutMs,
  );
  if (result?.exceptionDetails) {
    throw new Error(
      result.exceptionDetails.exception?.description ??
        result.exceptionDetails.text ??
        '页面执行异常',
    );
  }
  return result?.result?.value;
}

/**
 * 调用 window.yunaShell.invoke
 * @param {object} cdp CDP 会话
 * @param {string} channel 通道名
 * @param {...unknown} args 参数
 */
export async function invoke(cdp, channel, ...args) {
  const expression = `window.yunaShell.invoke(${JSON.stringify(channel)}, ...${JSON.stringify(args)})`;
  return evaluate(cdp, expression, 90_000);
}

/** 等待 preload 桥接就绪 */
export async function waitForApp(cdp, timeoutMs = 60_000) {
  await poll(
    () => evaluate(cdp, 'Boolean(window.yunaShell?.invoke)').catch(() => false),
    (ready) => ready === true,
    timeoutMs,
    500,
  );
}

/** 等待 React 根节点渲染出子树 */
export async function waitForRoot(cdp, timeoutMs = 60_000) {
  await poll(
    () =>
      evaluate(
        cdp,
        'Boolean(document.querySelector("#root")?.childElementCount)',
      ).catch(() => false),
    (ready) => ready === true,
    timeoutMs,
    500,
  );
}

/** 等待选择器可见 */
export async function waitForSelector(cdp, selector, timeoutMs = 15_000) {
  // 表达式参数
  const expression = `(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    return !!el && el.getClientRects().length > 0;
  })()`;
  await poll(
    () => evaluate(cdp, expression).catch(() => false),
    (visible) => visible === true,
    timeoutMs,
    300,
  );
}

/** 点击选择器（原生 click） */
export async function clickSelector(cdp, selector) {
  const clicked = await evaluate(
    cdp,
    `(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return false;
      el.scrollIntoView({ block: 'center', inline: 'center' });
      el.click();
      return true;
    })()`,
  );
  return clicked === true;
}

/** 保存页面截图，失败返回 null */
export async function captureScreenshot(cdp, outDir, name) {
  if (!cdp?.call) {
    return null;
  }
  try {
    // 等待两帧，确保画面已合成
    await evaluate(
      cdp,
      'new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))',
      5_000,
    ).catch(() => undefined);
    // 截图结果
    const shot = await cdp.call('Page.captureScreenshot', { format: 'png' }, 10_000);
    if (typeof shot?.data !== 'string') {
      return null;
    }
    // 截图路径
    const file = path.join(outDir, `${name}.png`);
    fs.writeFileSync(file, Buffer.from(shot.data, 'base64'));
    return file;
  } catch {
    return null;
  }
}

/** 读取控制台尾部文本 */
export function consoleTail(cdp, max = 6000) {
  try {
    return tailText(cdp?.consoleMessages?.join('\n') ?? '', max);
  } catch {
    return '';
  }
}

/** 关闭 CDP 连接，忽略关闭失败 */
export function closeCdp(cdp) {
  try {
    cdp?.ws?.close();
  } catch {
    // 关闭失败不影响清理
  }
}
