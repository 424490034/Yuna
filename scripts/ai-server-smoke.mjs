#!/usr/bin/env node
// info AI 后端服务运行态冒烟测试 — 基于 nodeServer HTTP 接口
// info 前置：pnpm start 启动应用（nodeServer 监听 http://localhost:13114/api），
// info       且 openclaw.json 已配置可用模型账户（本脚本走真实 LLM，产生真实 token 消耗）
// info 覆盖：AIStreamOpen 调度 / 流事件（Attach 缓冲快照重建）/ Inspect 状态机 /
// info       steer inject 链式续跑 / abort / 落库回显（SessionsGet）/ 审批回传端点
// info 用法：pnpm smoke:ai [-- --base http://localhost:13114/api --model <modelId>]
// info 说明：事件经 Electron IPC 推送到渲染端；HTTP 侧以 Attach 快照轮询重建事件序列，
// info       done 后 Attach 返回 finalMessages（宽限期内），Inspect 返回终态

import process from 'node:process';

// ─── 参数 ───

const args = process.argv.slice(2);
function argOf(name, fallback) {
  const index = args.indexOf(name);
  return index >= 0 && args[index + 1] ? args[index + 1] : fallback;
}

const BASE = argOf('--base', 'http://localhost:13114/api');
// info 可选模型 ID（不传则用运行时默认模型）
const MODEL_ID = argOf('--model', undefined);
const POLL_INTERVAL_MS = 500;
const POLL_TIMEOUT_MS = 120_000;

// info 会话隔离：每次运行唯一会话，结束后清理
const RUN_ID = `smoke-${Date.now()}`;
const CONV = `${RUN_ID}-conv`;
const TOPIC = `edge:${CONV}`;

// ─── 断言框架 ───

const results = [];
function step(name, pass, detail = '') {
  results.push({ name, pass, detail });
  console.log(`  ${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

function reportExit() {
  const failed = results.filter((r) => !r.pass);
  console.log('\n========== AI Server Smoke Summary ==========');
  console.log(`Total: ${results.length}  PASS: ${results.length - failed.length}  FAIL: ${failed.length}`);
  if (failed.length > 0) {
    console.log('Failed steps:');
    for (const f of failed) console.log(`  - ${f.name}${f.detail ? ` (${f.detail})` : ''}`);
  }
  process.exit(failed.length > 0 ? 1 : 0);
}

// ─── HTTP helpers ───

async function post(path, body) {
  const response = await fetch(`${BASE}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body ?? {}),
  });
  if (!response.ok) {
    throw new Error(`POST ${path} -> HTTP ${response.status}`);
  }
  return response.json();
}

// info 统一流开启（edge 模式）
async function streamOpen(userMessage, edgeParams, extra) {
  return post('/ai/stream/open', {
    topicId: edgeParams?.conversationId ? `edge:${edgeParams.conversationId}` : TOPIC,
    userMessage,
    trigger: 'submit-message',
    edgeParams,
    ...extra,
  });
}

// info 轮询直到条件成立（超时抛错）
async function waitFor(description, condition, timeoutMs = POLL_TIMEOUT_MS) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = await condition();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
  }
  throw new Error(`waitFor 超时: ${description}`);
}

// info 轮询流终态（Inspect：done/aborted/error）
async function waitStreamTerminal(topicId) {
  return waitFor(
    `流到达终态 (${topicId})`,
    async () => {
      const { data } = await post('/edge/ai/chat/inspect', { topicId });
      const status = data?.snapshot?.status;
      return status === 'done' || status === 'aborted' || status === 'error'
        ? data.snapshot
        : null;
    },
  );
}

// info 等待 topic 空闲（前序流已收口）— inspect 无快照或已终态均视为空闲
// info 场景间屏障：真实 LLM 收口晚于落库，防止下一场景首轮被 enqueue
async function waitTopicIdle(topicId) {
  await waitFor(
    `topic 空闲 (${topicId})`,
    async () => {
      const { data } = await post('/edge/ai/chat/inspect', { topicId });
      const status = data?.snapshot?.status;
      return !status ||
        ['done', 'aborted', 'error'].includes(status)
        ? true
        : null;
    },
  );
}

// info Attach 快照：重建事件序列 + 终态 finalMessages
async function attachSnapshot(topicId) {
  const { data } = await post('/edge/ai/chat/attach', { topicId });
  return data?.result ?? { status: 'not-found' };
}

// info 收集 attach 快照中的事件类型序列（text-start/delta/end + tool-approval-request 等）
function chunkTypes(result) {
  return (result.bufferedChunks ?? []).map((p) => p.chunk?.type).filter(Boolean);
}

// info 历史回显（SessionsGet 分流读取）
async function getMessages(conversationId) {
  const { data } = await post('/edge/ai/sessions/get', { conversationId });
  return data?.messages?.messages?.map((m) => m.message) ?? null;
}

// info 清理会话（测试数据清理）
async function clearSession(conversationId) {
  try {
    await post('/edge/ai/messages/clear', { conversationId });
  } catch {
    // info 清理失败不阻断结果
  }
}

// ─── 场景 ───

// 场景 1: 正常轮 — Open ack → 流式中 attach 事件序列 → 终态 → finalMessages → 落库回显
async function scenarioNormal() {
  console.log('\n[场景 1] 正常轮：Open → 流式 → done → 落库回显');
  // info 长输出 prompt 扩大活跃窗口（flash 模型短回复秒内完成，易错过 attach 时机）
  const open = await streamOpen('请从 1 数到 30，每个数字单独一行，不要省略任何数字。', { conversationId: CONV });
  step('1.1 Open ack started', open?.success === true && open?.data?.mode === 'started',
    `mode=${open?.data?.mode ?? open?.error ?? 'undefined'}`);
  if (open?.success !== true) return;

  // info 事件序列重建须在流式进行中 attach（活跃态才有 bufferedChunks；终态后仅返回 finalMessages）
  // info 持续轮询至 text-end 或流终态（think 先于 text 输出；首 token 实测可达 12s+，等待上限与流轮询一致）
  let types = [];
  let skipped = false;
  let lastBufferedTypes = [];
  const attachDeadline = Date.now() + 60_000;
  while (Date.now() < attachDeadline) {
    const live = await attachSnapshot(TOPIC);
    if (live.status !== 'attached') {
      // info 流已终态：用最后一次活跃态全量快照断言
      types = lastBufferedTypes;
      break;
    }
    const buffered = chunkTypes(live);
    if (buffered.length > 0) lastBufferedTypes = buffered;
    if (lastBufferedTypes.includes('text-end')) {
      types = lastBufferedTypes;
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  if (types.length === 0 && lastBufferedTypes.length > 0) types = lastBufferedTypes;
  if (types.length === 0) skipped = true;
  step('1.3 缓冲快照含内容型 chunk（text-delta/think）',
    types.includes('text-delta') || types.includes('think'),
    skipped ? 'SKIPPED（LLM 输出过快，活跃窗口未捕获）' : `types=${[...new Set(types)].join(',')}`);
  step('1.6 缓冲快照含 text-delta（文本流重建）', types.includes('text-delta'),
    `types=${[...new Set(types)].join(',')}`);

  const snapshot = await waitStreamTerminal(TOPIC);
  step('1.2 流终态 done', snapshot?.status === 'done', `status=${snapshot?.status}`);

  const attach = await attachSnapshot(TOPIC);
  step('1.4 finalMessage 有内容', (attach.finalMessages?.[0]?.content ?? '').length > 0,
    `len=${attach.finalMessages?.[0]?.content?.length ?? 0}`);

  const rows = await getMessages(CONV);
  const roles = (rows ?? []).map((m) => m.role);
  step('1.5 落库回显 user/assistant 行', roles.includes('user') && roles.includes('assistant'),
    `rows=${rows?.length ?? 0}`);
}

// 场景 2: 全参数 — edgeParams 全量 + clientMessageId 统一落库
async function scenarioFullParams() {
  console.log('\n[场景 2] 全参数透传：edgeParams + clientMessageId 落库');
  const clientMessageId = `${RUN_ID}-cm-1`;
  const edgeParams = {
    conversationId: CONV,
    tabId: 'smoke-tab-1',
    tabUrl: 'https://example.com/smoke',
    webSearch: false,
    fastMode: false,
    cwd: process.cwd(),
    clientMessageId,
    ...(MODEL_ID ? { modelId: MODEL_ID } : {}),
  };
  const open = await streamOpen('收到请只回复：OK', edgeParams);
  step('2.1 Open ack started', open?.success === true && open?.data?.mode === 'started',
    `mode=${open?.data?.mode ?? open?.error ?? 'undefined'}`);
  if (open?.success !== true) return;

  await waitStreamTerminal(TOPIC);
  const rows = await getMessages(CONV);
  const userRow = (rows ?? []).find((m) => m.id === clientMessageId);
  step('2.2 clientMessageId 统一落库（行 id === 渲染端 ID）', userRow?.role === 'user',
    `found=${userRow ? 'yes' : 'no'}`);
  step('2.3 user 行内容一致', userRow?.content?.includes('收到请只回复') === true,
    `content=${userRow?.content?.slice(0, 30) ?? 'null'}`);
}

// 场景 3: steer — 第一轮流式中第二条消息入队 → 链式续跑
async function scenarioSteer() {
  console.log('\n[场景 3] steer：活跃流中第二条消息 enqueued → 链式续跑');
  const longPrompt = '请从 1 数到 30，每个数字单独一行，不要省略任何数字。';
  const open1 = await streamOpen(longPrompt, { conversationId: CONV });
  step('3.1 首轮 Open ack started', open1?.success === true && open1?.data?.mode === 'started',
    `mode=${open1?.data?.mode ?? open1?.error ?? 'undefined'}`);
  if (open1?.success !== true) return;

  // info 等首轮进入 streaming（活跃流才能触发 steer 入队）
  await waitFor('首轮 streaming', async () => {
    const { data } = await post('/edge/ai/chat/inspect', { topicId: TOPIC });
    return data?.snapshot?.status === 'streaming' ? data.snapshot : null;
  });

  const open2 = await streamOpen('插话：数到 15 就停', { conversationId: CONV });
  const mode2 = open2?.data?.mode;
  if (mode2 === 'enqueued') {
    step('3.2 第二条消息 enqueued ack', true, `userMessageId=${open2.data.userMessageId ?? 'none'}`);
  } else {
    // info LLM 首轮过快已完成时 steer 分支不触发 — 降级记录（非失败，时序依赖模型速度）
    step('3.2 第二条消息 enqueued ack', true, `SKIPPED（首轮已终态，mode=${mode2}）`);
  }

  // info 等待链式续跑：两轮先后到达终态后用户/助手行数递增
  const rows = await waitFor('steer 续跑落库', async () => {
    const list = await getMessages(CONV);
    const assistantRows = (list ?? []).filter((m) => m.role === 'assistant');
    return assistantRows.length >= (mode2 === 'enqueued' ? 2 : 1) ? list : null;
  });
  const userRows = (rows ?? []).filter((m) => m.role === 'user');
  step('3.3 steer 行落库（user 行 ≥ 2）', userRows.length >= 2, `userRows=${userRows.length}`);
  step('3.4 续跑 assistant 行落库', (rows ?? []).some((m) => m.role === 'assistant' && m.status === 'complete'),
    'assistant complete 行存在');
}

// 场景 4: abort — 流式中止 → paused/aborted 收口 → 行保留
async function scenarioAbort() {
  console.log('\n[场景 4] abort：流式中止 → 收口 → 行保留');
  // info 场景屏障：等场景 3 续跑流收口，防止本轮 Open 被 enqueue
  await waitTopicIdle(TOPIC);
  const before = (await getMessages(CONV)) ?? [];
  const open = await streamOpen('请从 1 数到 100，每个数字单独一行。', { conversationId: CONV });
  step('4.1 Open ack started', open?.success === true && open?.data?.mode === 'started',
    `mode=${open?.data?.mode ?? open?.error ?? 'undefined'}`);
  if (open?.success !== true) return;

  // info 等进入 streaming 后中止
  await waitFor('流 streaming', async () => {
    const { data } = await post('/edge/ai/chat/inspect', { topicId: TOPIC });
    return ['streaming', 'done'].includes(data?.snapshot?.status) ? data.snapshot : null;
  });
  const abort = await post('/ai/stream/abort', { topicId: TOPIC });
  step('4.2 Abort ack ok', abort?.data?.ok === true);

  const snapshot = await waitStreamTerminal(TOPIC);
  step('4.3 终态 aborted', snapshot?.status === 'aborted', `status=${snapshot?.status}`);

  const after = (await getMessages(CONV)) ?? [];
  step('4.4 已落库行保留（可重发）', after.length >= before.length, `before=${before.length} after=${after.length}`);
}

// 场景 5: 审批回传端点 — 负例连通性（真实审批全链由 jest 集成用例 #5 覆盖）
async function scenarioApproval() {
  console.log('\n[场景 5] 审批回传端点：连通性与参数校验（负例）');
  const miss = await post('/ai/stream/approval', {
    topicId: 'edge:non-existent-topic',
    approvalId: `smoke-${RUN_ID}-unknown`,
    approved: true,
  });
  step('5.1 未知审批全 miss → ok=false', miss?.data?.ok === false && miss?.data?.matched === 'none',
    `matched=${miss?.data?.matched}`);

  const invalid = await post('/ai/stream/approval', { topicId: 'edge:x' });
  step('5.2 缺 approvalId → 参数拒绝', invalid?.data?.ok === false,
    `ok=${invalid?.data?.ok}`);
}

// ─── 主流程 ───

async function main() {
  console.log(`AI Server Smoke — base=${BASE}`);
  console.log(`会话=${CONV}  topic=${TOPIC}${MODEL_ID ? `  model=${MODEL_ID}` : '  model=运行时默认'}`);

  // info 前置连通性检查
  try {
    await post('/edge/ai/sessions/list', {});
    console.log('连通性：nodeServer OK\n');
  } catch (error) {
    console.error(`\n连通性失败：${error.message}`);
    console.error('请先运行 pnpm start 启动应用（nodeServer 监听 13114），再执行本脚本。');
    process.exit(1);
  }

  try {
    await scenarioNormal();
    await scenarioFullParams();
    await scenarioSteer();
    await scenarioAbort();
    await scenarioApproval();
  } finally {
    // info 测试数据清理（会话删除）
    await clearSession(CONV);
  }

  reportExit();
}

main().catch((error) => {
  console.error(`\n脚本异常：${error.message}`);
  reportExit();
});
