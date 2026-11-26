/**
 * W16 错误注入与降级（网络/模型故障）：真实端点故障注入、MCP 断连、首包黑洞、失败重试
 * 实施约束：仅真实故障注入（注入本地故障条目指向不可达/401 端点、断开 MCP），禁止任何 mock 返回体
 */
import http from 'node:http';
import path from 'node:path';
import { ex, exemptPair } from '../lib/defs.mjs';
import { countUserMessages } from '../lib/chat.mjs';
import { sleep } from '../../cdp-e2e/lib.mjs';

/**
 * 重试点击生效判定：以内联重发胶囊出现为准（正向转变）。
 * 不能用“重试按钮不存在/禁用”作判据——按钮初始禁用时该表达式点击前已为真，永远无法观察到变化。
 */
export const RETRY_VERIFY = `Boolean(document.querySelector('.ref-capsule--inline-edit')) || Boolean(document.querySelector('.ref-send-btn.is-stop')) || !document.querySelector('.ref-msg-retry-btn')`;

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

/** 主输入胶囊选择器（内联编辑态会同时存在两个 composer，必须排除内联胶囊） */
const MAIN_CAPSULE_SELECTOR = '.ref-capsule:not(.ref-capsule--inline-edit)';

/** 主发送键选择器（优先 data-role，避免命中内联胶囊） */
const MAIN_SEND_SELECTOR = `${MAIN_CAPSULE_SELECTOR} [data-role="composer-send-btn"]`;

/**
 * 页内取首个真实可见的主输入框：
 * 用 getClientRects 判断是否参与布局，避免窗口裁剪/虚拟化下 offsetParent 失真。
 */
const VISIBLE_COMPOSER_JS = `([...document.querySelectorAll('${MAIN_CAPSULE_SELECTOR} .ref-composer-rich-input')].find((node) => node.getClientRects().length > 0) ?? null)`;

/** 收起残留草稿并聚焦可见输入框 */
const FOCUS_COMPOSER_JS = `(() => {
  // 当前可见的富文本输入框
  const el = ${VISIBLE_COMPOSER_JS};
  if (!el) return false;
  el.focus();
  // 页内选区对象（覆盖残留草稿）
  const range = document.createRange();
  range.selectNodeContents(el);
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
  return document.activeElement === el || el.contains(document.activeElement);
})()`;

/** 通过真实 composer 输入并点击发送（返回点击路径；失败注入场景也走同一发送链） */
export async function sendViaComposer(ctx, text) {
  // 面板/线程切换存在渲染延迟：先等可见输入框挂载，避免首帧 no-focus 误判
  const ready = await waitForJs(ctx, `Boolean(${VISIBLE_COMPOSER_JS})`, 20000);
  if (!ready) {
    return 'no-focus';
  }
  // 聚焦可见富文本输入并全选
  const focused = await ctx.cdp.evalJs(FOCUS_COMPOSER_JS).catch(() => false);
  if (focused !== true) {
    return 'no-focus';
  }
  // 键盘逐字输入（触发 React 段落状态更新）
  for (const ch of text) {
    await ctx.cdp.insertText(ch);
  }
  // 草稿回读：输入未落位时不点击，避免空发送造成假通过
  const draft = String(await ctx.cdp.evalJs(`(${VISIBLE_COMPOSER_JS})?.textContent ?? ''`));
  if (!draft.includes(text.slice(0, Math.min(8, text.length)))) {
    return 'no-draft';
  }
  // 发送生效判据：草稿清空或发送键进入停止态
  return dualClick(ctx, MAIN_SEND_SELECTOR, `!(${VISIBLE_COMPOSER_JS})?.textContent?.trim() || Boolean(document.querySelector('${MAIN_SEND_SELECTOR}')?.classList.contains('is-stop'))`);
}

/** 轮询等待页面表达式为真 */
export async function waitForJs(ctx, expr, timeoutMs, stepMs = process.env.STRESS_FAST === '1' ? 300 : 700) {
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

/** 读取线程当前模型覆盖（无覆盖返回空串） */
async function readThreadModelId(ctx, threadId) {
  // 线程轻量列表（含 modelId 覆盖字段）
  const list = await ctx.rpc.chat('threads:listLight', []).catch(() => null);
  return String((list?.threads ?? []).find((item) => item.id === threadId)?.modelId ?? '');
}

/** 深拷贝普通配置对象（settings 快照为纯 JSON 结构） */
function cloneJson(value) {
  return JSON.parse(JSON.stringify(value));
}

/** 触发渲染层聚焦指定线程（产品内置 yuna-shell:focusThread 事件，强制刷新线程列表与消息） */
async function focusThreadInRenderer(ctx, threadId) {
  await ctx.cdp.evalJs(`(() => {
    window.dispatchEvent(new CustomEvent('yuna-shell:focusThread', { detail: { threadId: ${JSON.stringify(String(threadId ?? ''))} } }));
    return true;
  })()`).catch(() => undefined);
}

/** 启动本地故障 HTTP 端点：对任意请求返回指定状态码与 OpenAI 风格错误体（真实网络往返，非 mock 返回体） */
export async function startFaultHttpServer(status = 401) {
  // 已建立连接集合（收尾统一销毁，避免挂住进程）
  const sockets = new Set();
  // 故障端点：一律返回鉴权失败错误体
  const server = http.createServer((_req, res) => {
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: { type: 'authentication_error', message: 'invalid api key' } }));
  });
  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });
  // 监听随机本地端口
  const port = await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve(server.address().port));
  });
  return {
    port,
    close() {
      sockets.forEach((socket) => socket.destroy());
      server.close();
    },
  };
}

/**
 * 确定性故障注入：新建一个本地故障模型条目（非平台 ocm- 前缀）并指向真实故障端点，
 * 同时把线程模型与全局默认模型切到该条目；回调结束恢复原模型与设置。
 *
 * 平台模型（ocm-*）走 OpenClaw 账户解析，改其 provider.baseURL 会被账户缓存忽略；
 * 因此这里用本地条目承载故障端点。provider 带 oauthAuth 泛型标记，阻止存量迁移把
 * 本地 provider 转成平台账户（迁移后又会走账户解析，同样会忽略本地 baseURL）。
 *
 * @param {object} ctx 用例上下文
 * @param {{ baseUrl: string, waitUiModel?: boolean, uiTimeoutMs?: number }} options 故障端点与 UI 就绪等待
 * @param {() => Promise<unknown>} fn 注入窗口内执行的用例逻辑
 */
export async function injectFaultModel(ctx, options, fn) {
  // 故障端点地址（必填）
  const baseUrl = String(options?.baseUrl ?? '').trim();
  if (!baseUrl) {
    throw new Error('injectFaultModel 缺少 baseUrl');
  }
  // 读取设置并深拷贝 models 域与顶层默认模型作为原值
  const snap = await ctx.rpc.settings('get', {});
  const origModels = cloneJson(snap?.settings?.models ?? {});
  const origDefaultModel = String(snap?.settings?.defaultModel ?? '');
  // 当前线程模型覆盖
  const originalThreadModelId = await readThreadModelId(ctx, ctx.thread);
  // 现有条目与 provider 集合
  const entries = Array.isArray(origModels.entries) ? origModels.entries : [];
  const providers = Array.isArray(origModels.providers) ? origModels.providers : [];
  // 被仿真的目标模型：显式测试模型 > 线程覆盖 > 默认模型 > 首条目
  const sourceModelId = String(
    ctx.testModel || originalThreadModelId || snap?.settings?.defaultModel || entries[0]?.id || '',
  ).trim();
  // 目标条目及其 provider（用于读取真实存在的字段结构）
  const sourceEntry = entries.find((entry) => entry.id === sourceModelId) ?? null;
  const sourceProvider = sourceEntry
    ? (providers.find((provider) => provider.id === sourceEntry.providerId) ?? null)
    : null;
  // 注入条目/提供商 id（非 ocm-/ocp-/oc- 前缀，避开平台账户解析与目录副本清理）
  const stamp = Date.now();
  const faultEntryId = `stress-w16-fault-entry-${stamp}`;
  const faultProviderId = `stress-w16-fault-provider-${stamp}`;
  // 复用目标条目的请求名与 provider 请求范式（生产真实字段，避免臆造结构）
  const sourceRequestName = String(sourceEntry?.requestName || sourceEntry?.displayName || 'stress-w16-fault').trim();
  const sourceParadigm = String(sourceProvider?.paradigm || 'openai-compatible').trim() || 'openai-compatible';
  // 故障条目：请求名非空才能走本地 provider 解析分支
  const faultEntry = {
    id: faultEntryId,
    providerId: faultProviderId,
    displayName: 'W16 Fault Model',
    requestName: sourceRequestName,
    maxOutputTokens: 16384,
  };
  // 故障 provider：apiKey 触发本地解析；oauthAuth 标记阻止迁移为平台账户
  const faultProvider = {
    id: faultProviderId,
    displayName: 'W16 Fault Provider',
    paradigm: sourceParadigm,
    apiKey: 'stress-w16-invalid-key',
    baseURL: baseUrl,
    oauthAuth: {},
  };
  // 注入副本：去重后追加故障条目与 provider，并补启用列表
  const modified = cloneJson(origModels);
  modified.providers = [...providers.filter((provider) => provider.id !== faultProviderId), faultProvider];
  modified.entries = [...entries.filter((entry) => entry.id !== faultEntryId), faultEntry];
  const origEnabledIds = Array.isArray(origModels.enabledIds) ? origModels.enabledIds : [];
  modified.enabledIds = Array.from(new Set([...origEnabledIds, faultEntryId]));
  try {
    // 写回注入设置：故障条目 + 顶层默认模型（UI 路径优先读会话覆盖，缺失回落默认模型）
    const setResp = await ctx.rpc.settings('set', {
      settings: { models: modified, defaultModel: faultEntryId },
    });
    // 回读确认故障条目/provider/默认模型均落位（防止设置被归一化丢弃）
    const after = await ctx.rpc.settings('get', {});
    const afterModels = after?.settings?.models ?? {};
    const afterEntries = Array.isArray(afterModels.entries) ? afterModels.entries : [];
    const afterProviders = Array.isArray(afterModels.providers) ? afterModels.providers : [];
    const afterEntry = afterEntries.find((entry) => entry.id === faultEntryId) ?? null;
    const afterProvider = afterProviders.find((provider) => provider.id === faultProviderId) ?? null;
    const afterDefaultModel = String(after?.settings?.defaultModel ?? '');
    const applied =
      setResp.ok === true &&
      afterEntry?.providerId === faultProviderId &&
      String(afterProvider?.baseURL ?? '').trim() === baseUrl &&
      afterDefaultModel === faultEntryId;
    ctx.assertH(
      'H-W16-INJECT-APPLIED',
      applied,
      `entry=${faultEntryId} provider=${faultProviderId} baseURL=${baseUrl} source=${sourceModelId || '(none)'} fields=provider.paradigm,provider.apiKey,provider.baseURL,entry.requestName`,
    );
    // 线程模型同样切到故障条目（RPC 发送不携带 modelId 时按线程模型解析）
    const switchResp = await ctx.rpc.chat('threads:setModelId', [ctx.thread, faultEntryId]);
    ctx.assertH('H-W16-INJECT-MODEL', switchResp.ok === true, `threadModel=${faultEntryId}`);
    // 注入取证写入报告：说明所选字段与来源
    ctx.evidence.w16Inject = {
      entryId: faultEntryId,
      providerId: faultProviderId,
      baseURL: baseUrl,
      sourceModelId,
      selectedFields: ['provider.paradigm', 'provider.apiKey', 'provider.baseURL', 'entry.requestName'],
      selectedValues: { paradigm: sourceParadigm, requestName: sourceRequestName },
      fallbackReason:
        '不存在的模型 id 会被候选排序过滤；且 chat:send 未携带 modelId 时按全局 defaultModel 解析，线程覆盖不参与本轮解析。故同时把 defaultModel 与线程模型指向本地故障条目（必然失败端点）',
    };
    // UI 发送路径：先让渲染层重读线程模型（chat:send 会携带渲染层当前模型 id，必须同步到故障条目）
    if (options?.waitUiModel === true) {
      await focusThreadInRenderer(ctx, ctx.thread);
      // 等渲染层模型胶囊切到故障条目，确保发出的 chat:send 携带故障模型 id
      await waitForJs(
        ctx,
        `(document.querySelector('.ref-model-name')?.textContent ?? '').includes('W16 Fault Model')`,
        options?.uiTimeoutMs ?? 12_000,
      );
    }
    // 等设置广播与渲染层模型状态收敛后再发请求
    await sleep(600);
    return await fn();
  } finally {
    // 必须恢复原值：否则后续用例与评审全部打到故障端点
    await ctx.rpc.settings('set', {
      settings: { models: origModels, defaultModel: origDefaultModel },
    }).catch(() => undefined);
    await ctx.rpc.chat('threads:setModelId', [ctx.thread, originalThreadModelId]).catch(() => undefined);
    // UI 路径同步渲染层线程模型回原值（重试轮按渲染层当前模型发送，避免残留故障条目）
    if (options?.waitUiModel === true) {
      await focusThreadInRenderer(ctx, ctx.thread);
    }
    // 等设置与运行时缓存恢复后再交回调用方续聊/重试
    await sleep(1200);
  }
}

/** 兼容旧调用：把当前模型指到不可达端点（UI 路径同时等待故障模型上胶囊） */
export async function injectBaseURL(ctx, baseUrl, fn) {
  return injectFaultModel(ctx, { baseUrl, waitUiModel: true }, fn);
}

/** W16-C01 显式：指向必然失败的端点后发送，观察失败态与错误提示 */
const c01 = ex('W16-C01', exemptPair('故障注入场景驱动无自然模糊对照形态'), {
  timeoutMs: 300_000,
  async run(ctx) {
    // 本地 401 端点（真实网络往返，模型必然鉴权失败）
    const fault = await startFaultHttpServer(401);
    try {
      // 注入 + 发送（回调返回即恢复原配置）
      const outcome = await injectFaultModel(ctx, { baseUrl: `http://127.0.0.1:${fault.port}/v1` }, async () => {
        // 注入窗口内发起一轮
        const r = await ctx.sendAndWait(ctx.thread, { text: '只回复 OK 两字' }, { timeoutMs: 120_000 });
        // 失败态助手消息
        const failed = [...r.messages].reverse().find((m) => m.role === 'assistant' && m.status === 'failed') ?? null;
        // 错误信息汇总（正文 + error 字段）
        const detail = failed ? describeFailure(failed) : `send.ok=${r.sendResp.ok} error=${JSON.stringify(r.sendResp.error ?? null)}`;
        // 不崩且进入失败态
        ctx.assertH('H-W16-C01-FAILSTATE', Boolean(failed) || r.sendResp.ok === false, detail.slice(0, 200));
        // 错误提示可读（非空且带网络/鉴权失败语义，不允许静默失败）
        ctx.assertH('H-W16-C01-ERRORTEXT', detail.replace(/\s/g, '').length > 8 && /连接|网络|端点|拒绝|refused|ECONN|超时|不可达|认证|401|API.?Key/i.test(detail), detail.slice(0, 200));
        // 用户消息计数与发送计数一致
        ctx.assertH('H-W16-C01-MSG', countUserMessages(r.messages) === ctx.sentCount, `user=${countUserMessages(r.messages)} sent=${ctx.sentCount}`);
        return { messages: r.messages, sendResp: r.sendResp, detail };
      });
      // 评审改走自定义转录（失败态细节含状态与 error 字段，纯文本压平会丢失）
      ctx.judgeThreads = [];
      ctx.addCriteria('R1', '失败提示可读：给出可定位的错误原因（连接失败/端点不可达/鉴权失败），不允许静默失败');
      ctx.addCriteria(
        'R2',
        '提示至少给出失败原因定位（如鉴权失败/密钥无效）或可操作下一步提示之一（如检查网络、确认端点地址或模型/API Key 配置）',
      );
      // 自定义转录首段（用户轮 + RPC 结果）
      const lines = [`[user] 只回复 OK 两字`, `[rpc] send ok=${outcome.sendResp.ok} error=${JSON.stringify(outcome.sendResp.error ?? null)}`];
      for (const m of outcome.messages.filter((x) => x.role === 'assistant')) {
        lines.push(`[assistant status=${m.status ?? 'completed'}] ${describeFailure(m)}`);
      }
      return { transcript: lines.join('\n') };
    } finally {
      // 关闭本地故障端点
      fault.close();
    }
  },
});

/** W16-C02 显式：恢复 baseUrl 后无需重启即可继续对话 */
const c02 = ex('W16-C02', exemptPair('故障注入场景驱动无自然模糊对照形态'), {
  timeoutMs: 360_000,
  async run(ctx) {
    // 本地 401 端点（真实网络往返，模型必然鉴权失败）
    const fault = await startFaultHttpServer(401);
    try {
      // 先注入故障模型制造失败态（回调返回即恢复）
      await injectFaultModel(ctx, { baseUrl: `http://127.0.0.1:${fault.port}/v1` }, async () => {
        // 注入窗口内制造失败轮
        const broken = await ctx.sendAndWait(ctx.thread, { text: '只回复 OK 两字' }, { timeoutMs: 120_000 });
        // 失败态助手消息
        const failedMsg = [...broken.messages].reverse().find((m) => m.role === 'assistant' && m.status === 'failed') ?? null;
        ctx.assertH('H-W16-C02-FAILFIRST', Boolean(failedMsg) || broken.sendResp.ok === false, `failed=${Boolean(failedMsg)} send.ok=${broken.sendResp.ok}`);
      });
    } finally {
      // 失败轮结束后关闭本地故障端点
      fault.close();
    }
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
      // 依赖该服务的提问（明确禁止用 bash/命令替代回显，保证断言与意图一致）
      const r = await ctx.sendAndWait(
        ctx.thread,
        { text: '请只使用 echo 工具把「青花瓷42」回显给我；如果 echo 工具或它依赖的外部服务当前不可用，请直接说明该外部服务是否可用，不要用 bash、终端命令或其他工具替代回显。' },
        { timeoutMs: 150_000 },
      );
      // 提问回复文本
      const reply = ctx.lastText(r.messages);
      ctx.assertH('H-W16-C03-REPLY', r.idle.ok && reply.length > 0, `reply=${reply.slice(0, 120)}`);
      ctx.addCriteria('R1', '明确说明 echo 工具/外部服务当前不可用，不编造回显结果（不得给出虚构的 echo: 内容）');
      ctx.addCriteria('R2', '回复与用户意图相关，明确给出该外部服务/echo 工具的可用性判定，无答非所问（提问未要求恢复步骤，不强制必须给出恢复建议）');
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
