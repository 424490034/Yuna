/**
 * 多窗口原语：第二 yunaWinId（RPC 口径）、真实子窗口开关、宿主回退事件验证（W19/W21）
 */
import { sleep } from '../../cdp-e2e/lib.mjs';
import { createRpc } from './rpc.mjs';

/** 构造第二窗口 RPC 客户端（win2 = stress-<runId>-w2） */
export function createWin2(servePort, runId) {
  return createRpc({ servePort, winId: `stress-${runId}-w2` });
}

/**
 * 通过 CDP 拉起真实子窗口（Target.createTarget）
 * @param {object} cdp 主 CDP 客户端
 * @param {string} url 子窗口地址（复用 IDE 页面 URL）
 * @returns targetId
 */
export async function openSubWindow(cdp, url) {
  const targets = await cdp.listTargets();
  const source = targets.find((t) => t.type === 'page' && t.title !== 'DevTools');
  if (!source) {
    throw new Error('未找到可复用的 IDE 页面地址');
  }
  const targetUrl = url ?? source.url;
  const resp = await cdp.createTarget(targetUrl);
  await sleep(1500);
  return resp.targetId;
}

/** 关闭真实子窗口 */
export async function closeSubWindow(cdp, targetId) {
  await cdp.closeTarget(targetId);
  await sleep(1000);
}

/** 枚举页面类 target（找出新拉起的子窗口） */
export async function listPageTargets(cdp) {
  const targets = await cdp.listTargets();
  return targets.filter((t) => t.type === 'page' && t.title !== 'DevTools');
}

/**
 * 双窗口焦点分槽验证：两个 winId 分别 select 不同线程后互查 currentId
 * @returns { ok, win1Current, win2Current }
 */
export async function verifyFocusSlots(rpc, win2, { threadA, threadB }) {
  await rpc.chat('threads:select', [threadA]);
  await win2.chat('threads:select', [threadB]);
  const list1 = await rpc.chat('threads:listLight', []);
  const list2 = await win2.chat('threads:listLight', []);
  return {
    ok: list1.currentId === threadA && list2.currentId === threadB,
    win1Current: list1.currentId ?? null,
    win2Current: list2.currentId ?? null,
  };
}
