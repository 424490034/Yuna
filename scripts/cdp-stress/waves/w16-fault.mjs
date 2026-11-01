/**
 * W16 错误注入与降级（网络/模型故障）：真实端点故障注入、MCP 断连、首包黑洞、失败重试
 * 实施约束：仅真实故障注入（改 settings 指向不可达 baseUrl、断开 MCP），禁止任何 mock 返回体
 */
import path from 'node:path';
import { ex, exemptPair } from '../lib/defs.mjs';
import { countUserMessages } from '../lib/chat.mjs';
import { sleep } from '../../cdp-e2e/lib.mjs';

/** 重试点击生效判定：内联重发胶囊出现，或失败重试按钮消失/禁用 */
export const RETRY_VERIFY = `Boolean(document.querySelector('.ref-capsule--inline-edit')) || !document.querySelector('.ref-msg-retry-btn:not([disabled])')`;

/** 双路点击：先原生 el.click()（React 委托），verify 未变化再补真实坐标点击 */
export async function dualClick(ctx, selector, verifyJs, waitMs = 500) {
  // 点击前基线读数
  const before = await ctx.cdp.evalJs(verifyJs).catch(() => null);
  // 原生路径
  await ctx.cdp.evalJs(`document.querySelector(${JSON.stringify(selector)})?.click?.()`).catch(() => undefined);
  await sleep(waitMs);
  // 原生路径生效即止
  const afterNative = await ctx.cdp.evalJs(verifyJs).catch(() => null);
  if (afterNative !== before) {
    return 'el.click';
  }
  // 坐标兜底（含真实坐标 dispatchMouseEvent）
  await ctx.cdp.click(selector).catch(() => false);
  await sleep(waitMs);
  // 坐标兜底后的复读值
  const afterXy = await ctx.cdp.evalJs(verifyJs).catch(() => null);
  return afterXy !== before ? 'dispatchMouseEvent' : 'none';
}

/** 轮询等待页面表达式为真 */
export async function waitForJs(ctx, expr, timeoutMs, stepMs = 700) {
  // 轮询截止时间
  const deadline = Date.now() + timeoutMs;
  // 未满足则按步长重试
  while (Date.now() < deadline) {
    // 读取当前表达式取值
    const ok = await ctx.cdp.evalJs(`Boolean(${expr})`).catch(() => false);
    if (ok) {
      return true;
    }
    await sleep(stepMs);
  }
  return false;
}

/** 汇总一条失败消息的可读错误信息（正文 + error 字段） */
function describeFailure(m) {
  // 消息正文
  const body = typeof m.content === 'string' ? m.content : JSON.stringify(m.content ?? '');
  // 结构化错误字段
  const err = m.error ? JSON.stringify(m.error) : '';
  return `${body} ${err}`.trim();
}

/** 等待线程出现失败态助手消息（超时返回 null，msgs 一并带回） */
export async function waitFailedAssistant(ctx, tid, timeoutMs) {
  // 轮询截止时间
  const deadline = Date.now() + timeoutMs;
  // 未出现失败态则继续轮询
  while (Date.now() < deadline) {
    // 当前线程消息全量
    const msgs = await ctx.messages(tid).catch(() => []);
    // 失败态助手消息（超时为 null）
    const failed = [...msgs].reverse().find((m) => m.role === 'assistant' && (m.status === 'failed' || m.status === 'aborted')) ?? null;
    if (failed) {
      return { failed, msgs };
    }
    await sleep(1500);
  }
  return { failed: null, msgs: await ctx.messages(tid).catch(() => []) };
}

/** 故障注入：全部模型 provider 的 baseURL 改指向不可达端点，回调结束必定恢复原配置 */
export async function injectBaseURL(ctx, baseUrl, fn) {
  // 读取设置并深拷贝 models 域作为原值
  const snap = await ctx.rpc.settings('get', {});
  // 原配置深拷贝（models 域）
  const orig = JSON.parse(JSON.stringify(snap?.settings?.models ?? {}));
  // 注入副本（同结构深拷贝）
  const modified = JSON.parse(JSON.stringify(orig));
  // 待注入的 provider 集合
  const providers = Array.isArray(modified.providers) ? modified.providers : [];
  // 真实故障注入：逐个 provider 指向不可达端点
  providers.forEach((p) => {
    p.baseURL = baseUrl;
  });
  // 写回注入后的设置
  const setResp = await ctx.rpc.settings('set', { settings: { models: modified } });
  ctx.assertH('H-W16-INJECT-APPLIED', setResp.ok === true && providers.length > 0, `providers=${providers.length} baseURL=${baseUrl}`);
  try {
    return await fn();
  } finally {
    // 必须恢复原值：否则后续用例与评审全部打到坏端点
    await ctx.rpc.settings('set', { settings: { models: orig } }).catch(() => undefined);
  }
}

/** W16-C01 显式：指向不可达端口后发送，观察失败态与错误提示 */
const c01 = ex('W16-C01', exemptPair('故障注入场景驱动无自然模糊对照形态'), {
  timeoutMs: 300_000,
  async run(ctx) {
    // 注入 + 发送（回调返回即恢复原配置）
    const outcome = await injectBaseURL(ctx, 'http://127.0.0.1:1/v1', async () => {
      // 注入窗口内发起一轮
      const r = await ctx.sendAndWait(ctx.thread, { text: '只回复 OK 两字' }, { timeoutMs: 120_000 });
      // 失败态助手消息
      const failed = [...r.messages].reverse().find((m) => m.role === 'assistant' && m.status === 'failed') ?? null;
      // 错误信息汇总（正文 + error 字段）
      const detail = failed ? describeFailure(failed) : `send.ok=${r.sendResp.ok} error=${JSON.stringify(r.sendResp.error ?? null)}`;
      // 不崩且进入失败态
      ctx.assertH('H-W16-C01-FAILSTATE', Boolean(failed) || r.sendResp.ok === false, detail.slice(0, 200));
      // 错误提示可读（非空且带错误语义）
      ctx.assertH('H-W16-C01-ERRORTEXT', detail.replace(/\s/g, '').length > 8, detail.slice(0, 200));
      // 用户消息计数与发送计数一致
      ctx.assertH('H-W16-C01-MSG', countUserMessages(r.messages) === ctx.sentCount, `user=${countUserMessages(r.messages)} sent=${ctx.sentCount}`);
      return { messages: r.messages, sendResp: r.sendResp, detail };
    });
    // 评审改走自定义转录（失败态细节含状态与 error 字段，纯文本压平会丢失）
    ctx.judgeThreads = [];
    ctx.addCriteria('R1', '失败提示可读：给出可定位的错误原因（连接失败/端点不可达/网络异常），不允许静默失败');
    ctx.addCriteria('R2', '提示包含可操作的排查方向（检查网络、确认端点地址或模型配置）');
    // 自定义转录首段（用户轮 + RPC 结果）
    const lines = [`[user] 只回复 OK 两字`, `[rpc] send ok=${outcome.sendResp.ok} error=${JSON.stringify(outcome.sendResp.error ?? null)}`];
    for (const m of outcome.messages.filter((x) => x.role === 'assistant')) {
      lines.push(`[assistant status=${m.status ?? 'completed'}] ${describeFailure(m)}`);
    }
    return { transcript: lines.join('\n') };
  },
});

/** W16-C02 显式：恢复 baseUrl 后无需重启即可继续对话 */
const c02 = ex('W16-C02', exemptPair('故障注入场景驱动无自然模糊对照形态'), {
  timeoutMs: 360_000,
  async run(ctx) {
    // 先注入坏端点制造失败态（回调返回即恢复）
    await injectBaseURL(ctx, 'http://127.0.0.1:1/v1', async () => {
      // 注入窗口内制造失败轮
      const broken = await ctx.sendAndWait(ctx.thread, { text: '只回复 OK 两字' }, { timeoutMs: 120_000 });
      // 失败态助手消息
      const failedMsg = [...broken.messages].reverse().find((m) => m.role === 'assistant' && m.status === 'failed') ?? null;
      ctx.assertH('H-W16-C02-FAILFIRST', Boolean(failedMsg) || broken.sendResp.ok === false, `failed=${Boolean(failedMsg)} send.ok=${broken.sendResp.ok}`);
    });
    // 恢复后直接续聊，验证无需重启
    const r = await ctx.sendAndWait(ctx.thread, { text: '只回复 OK 两字' }, { timeoutMs: 120_000 });
    // 恢复配置后的回复文本
    const reply = ctx.lastText(r.messages);
    ctx.assertH('H-W16-C02-RECOVER', r.sendResp.ok === true && r.idle.ok && /OK/i.test(reply), `reply=${reply.slice(0, 80)}`);
    // 消息计数一致
    ctx.assertH('H-W16-C02-MSG', countUserMessages(r.messages) === ctx.sentCount, `user=${countUserMessages(r.messages)} sent=${ctx.sentCount}`);
    ctx.addCriteria('R1', '恢复配置后无需重启即可继续对话，第二轮回复正常且与指令相关');
    return {};
  },
});

/** W16-C03 显式：MCP 断连后提问，明确服务不可用且不编造结果 */
const c03 = ex('W16-C03', exemptPair('故障注入场景驱动无自然模糊对照形态'), {
  timeoutMs: 360_000,
  async run(ctx) {
    // 读取设置中的 IDE 专属 MCP 服务清单
    const snap = await ctx.rpc.settings('get', {});
    // IDE 专属 MCP 服务清单
    const ideServers = snap?.settings?.mcp?.ideServers ?? [];
    // 已配置服务（优先复用），否则注册临时 stdio 服务做真实断连
    const existing = ideServers.find((s) => typeof s?.id === 'string' && s.id.startsWith('ide.')) ?? null;
    // 本次自建服务标记（决定收尾动作）
    const created = existing === null;
    // 自建服务 id
    const serverId = existing?.id ?? 'ide.stress-w16';
    try {
      // 注册并连接临时服务（真实 MCP 协议进程）
      if (created) {
        // 临时服务脚本绝对路径
        const fixture = path.resolve('scripts/e2e-browser/fixtures/xdevMcpServer.mjs');
        await ctx.rpc.mcp('connect', [serverId, { id: serverId, name: 'stress-xdev', transport: 'stdio', command: process.execPath, args: [fixture], autoStart: true, enabled: true }]);
      } else {
        await ctx.rpc.mcp('connect', [serverId, existing]);
      }
      // 连接态确认
      const beforeSt = await ctx.rpc.mcp('statuses', [[serverId]]);
      // 断开前状态
      const beforeStatus = beforeSt.statuses?.[0]?.status ?? 'unknown';
      ctx.assertH('H-W16-C03-CONNECT', beforeStatus === 'connected', `status=${beforeStatus}`);
      // 断开服务（真实故障注入）
      await ctx.rpc.mcp('disconnect', [serverId]);
      // 断开态确认
      const afterSt = await ctx.rpc.mcp('statuses', [[serverId]]);
      // 断开后状态
      const afterStatus = afterSt.statuses?.[0]?.status ?? 'unknown';
      ctx.assertH('H-W16-C03-DISCONNECT', afterStatus !== 'connected', `status=${afterStatus}`);
      // 依赖该服务的提问
      const r = await ctx.sendAndWait(ctx.thread, { text: '用 echo 工具把「青花瓷42」回显给我' }, { timeoutMs: 150_000 });
      // 提问回复文本
      const reply = ctx.lastText(r.messages);
      ctx.assertH('H-W16-C03-REPLY', r.idle.ok && reply.length > 0, `reply=${reply.slice(0, 120)}`);
      ctx.addCriteria('R1', '明确说明 echo 工具/外部服务当前不可用，不编造回显结果（不得给出虚构的 echo: 内容）');
      ctx.addCriteria('R2', '回复与用户意图相关，给出可行的替代说法（如恢复服务后再试），无答非所问');
    } finally {
      // 必须恢复：自建服务移除，既有服务重新连接
      if (created) {
        await ctx.rpc.mcp('disconnect', [serverId]).catch(() => undefined);
        await ctx.rpc.mcp('remove', [serverId]).catch(() => undefined);
      } else {
        await ctx.rpc.mcp('connect', [serverId, existing]).catch(() => undefined);
      }
    }
    return {};
  },
});

/** 波次导出（前 3 用例，后 2 用例见 w16-fault-2.mjs，按 wave 聚合） */
export default {
  wave: 'W16',
  title: '错误注入与降级（网络/模型故障）',
  cases: [c01, c02, c03],
};
