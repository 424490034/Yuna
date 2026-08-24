// ============================================================================
// AI 长期任务执行 + 工具审批逻辑 REST 测试脚本
// 边界：src/main/utils/aiRuntime + src/renderer/src/components/ai/shared
// 重点验证：
//   1. 模型是否能够进行多个任务调用（多轮 tool-call/tool-result）来推进长期任务
//   2. 工具审批逻辑是否完整：通过调用审批批准工具（approval-policy/manage 始终允许）
//      → 模型自动放行 → 多轮推进；未批准工具 → SSE 收到 tool-approval-request 审批触发
//   3. agent-session / scheduled-task（aiRuntime 中长期任务机制）端点探测
// 全程真实操作（真实创建目录/文件），测试后清理
// ============================================================================
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const BASE = 'http://localhost:13114/api';
const MODEL_DEFAULT = 'custom-b2c9b1a7-3146-4fe7-b995-88d7d44c5729/deepseek-v4-flash';

// 结果统计
const stats = { pass: 0, fail: 0, errors: [] };
const logLines = [];

function log(...args) {
  const line = args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a, null, 2))).join(' ');
  const ts = new Date().toLocaleTimeString('zh-CN', { hour12: false });
  const full = `[${ts}] ${line}`;
  logLines.push(full);
  console.log(full);
}

function hr(title) {
  log('');
  log('='.repeat(80));
  log(title);
  log('='.repeat(80));
}

function record(name, ok, detail = '') {
  const mark = ok ? 'PASS' : 'FAIL';
  stats[ok ? 'pass' : 'fail'] += 1;
  if (!ok) stats.errors.push(`${name}: ${detail}`);
  log(`[${mark}] ${name}${detail ? ` => ${detail}` : ''}`);
}

// ---- HTTP 工具 ----
async function post(url, body, timeoutMs = 30000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    const text = await res.text();
    let data = null;
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
    return { status: res.status, ok: res.ok, data };
  } finally {
    clearTimeout(timer);
  }
}

// GET 请求（provider snapshot 等只读端点）
async function get(url, timeoutMs = 15000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'GET',
      signal: ctrl.signal,
    });
    const text = await res.text();
    let data = null;
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
    return { status: res.status, ok: res.ok, data };
  } finally {
    clearTimeout(timer);
  }
}

// ---- SSE 工具：流式读取，遇到指定事件类型提前中断（用于审批触发探测） ----
async function postSseUntil(url, body, stopType, timeoutMs = 120000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  const events = [];
  let rawStatus = null;
  let stoppedByType = false;
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    rawStatus = res.status;
    if (!res.ok || !res.body) {
      return { status: res.status, events, error: `HTTP ${res.status} ${await res.text().catch(() => '')}` };
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const parts = buffer.split('\n\n');
      buffer = parts.pop() ?? '';
      for (const part of parts) {
        for (const line of part.split('\n')) {
          if (line.startsWith('data: ')) {
            try {
              const ev = JSON.parse(line.slice(6));
              events.push(ev);
              // 命中目标事件即中断，验证审批触发后无需等完整流
              if (stopType && ev.type === stopType) {
                stoppedByType = true;
                ctrl.abort();
              }
            } catch {
              // 忽略非 JSON 行
            }
          }
        }
      }
      if (stoppedByType) break;
    }
    return { status: res.status, events, stoppedByType };
  } catch (e) {
    return { status: rawStatus, events, stoppedByType, error: e.name === 'AbortError' ? 'TIMEOUT' : String(e) };
  } finally {
    clearTimeout(timer);
  }
}

// 普通 SSE 全量读取
async function postSse(url, body, timeoutMs = 120000) {
  const r = await postSseUntil(url, body, null, timeoutMs);
  delete r.stoppedByType;
  return r;
}

function summarizeEvents(events) {
  if (!events.length) return { types: {}, toolCalls: [], text: '', lastType: '' };
  const types = {};
  const toolCalls = [];
  let text = '';
  let lastType = '';
  for (const e of events) {
    types[e.type] = (types[e.type] || 0) + 1;
    lastType = e.type;
    if (e.type === 'tool-call') toolCalls.push({ toolName: e.toolName ?? e.name, input: e.input ?? e.providerMetadata?.args });
    if (e.type === 'text-delta' && typeof e.text === 'string') text += e.text;
    if (e.type === 'text' && typeof e.text === 'string') text += e.text;
  }
  return { types, toolCalls, text, lastType };
}

// 删除目录（清理用）
function rmrf(dir) {
  if (!fs.existsSync(dir)) return;
  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch (e) {
    log(`清理临时目录失败: ${dir} => ${e.message}`);
  }
}

// ============================================================================
// P0: 环境检查 + 审批策略基线
// ============================================================================
async function part0() {
  hr('P0: 环境检查 - Provider 快照 / 审批策略基线');

  const snap = await get(`${BASE}/openclaw/provider-accounts/snapshot`, 15000);
  if (snap.ok && Array.isArray(snap.data?.data?.accounts)) {
    record('provider snapshot 可访问', true, `${snap.data.data.accounts.length} 个账户`);
  } else {
    record('provider snapshot 可访问', false, String(snap.data ?? snap.status));
  }

  const policy = await post(`${BASE}/ai/approval-policy/manage`, { action: 'list' }, 15000);
  const baseline = Array.isArray(policy.data?.tools) ? policy.data.tools : [];
  record('审批策略基线读取', Array.isArray(policy.data?.tools), JSON.stringify(baseline));
  return baseline;
}

// ============================================================================
// P1: 通过调用审批批准工具（approval-policy/manage add → 始终允许）
// ============================================================================
async function part1() {
  hr('P1: 通过调用审批批准工具（approval-policy/manage add）');

  // 批准 executeCommand：后续任务中模型调用该命令工具将被自动放行
  const add = await post(`${BASE}/ai/approval-policy/manage`, { action: 'add', toolName: 'executeCommand' }, 15000);
  const list = await post(`${BASE}/ai/approval-policy/manage`, { action: 'list' }, 15000);
  const tools = Array.isArray(list.data?.tools) ? list.data.tools : [];
  record('审批批准 executeCommand', add.ok && tools.includes('executeCommand'), `tools=${JSON.stringify(tools)}`);
  return tools;
}

// ============================================================================
// P2: 长期多步任务执行（工具已批准 → 自动放行 → 多轮工具调用推进任务）
// ============================================================================
async function part2() {
  hr('P2: 长期多步任务执行（多轮工具调用推进，executeCommand 已批准）');

  // 2.0 新建会话
  const create = await post(`${BASE}/ai/sessions/create`, { featureType: 'app', title: 'REST-长期任务' }, 15000);
  const convId = create.data?.data?.session?.id ?? create.data?.data?.id;
  if (!convId) {
    record('长期任务会话创建', false, String(create.data));
    return;
  }
  record('长期任务会话创建', true, `id=${convId}`);

  // 2.1 真实多步任务：创建临时目录 → 写文件 → 读取校验 → 汇总
  const tmpDir = `tmp_longtask_${Date.now()}`;
  const taskMsg = [
    '请使用 executeCommand 工具（终端命令）逐步完成以下真实文件操作任务，每一步都要真实执行并确认结果，最后用文字汇总你完成的每一步：',
    `1) 创建目录 d:\\code\\me\\yuan-platform\\scripts\\ai-rest-test\\${tmpDir}`,
    `2) 在该目录写入文件 a.txt，内容为 "step1 ok"`,
    `3) 读取 a.txt 的内容并报告`,
    `4) 在 a.txt 追加一行 "step2 ok"`,
    `5) 再次读取 a.txt 确认内容同时包含 step1 和 step2`,
    `6) 创建文件 b.txt 内容为 "done"`,
    '最后请用文字总结你完成的所有步骤与文件内容。',
  ].join('\n');

  log(`--- 发起长期任务（executeCommand 已批准，预计多轮工具调用）---`);
  const sse = await postSse(`${BASE}/app/ai/chat`, {
    message: taskMsg,
    conversationId: convId,
    modelId: MODEL_DEFAULT,
    stream: true,
  }, 300000);

  const sum = summarizeEvents(sse.events);
  const toolCallCount = sum.toolCalls.length;
  const toolResultCount = sum.types['tool-result'] ?? 0;
  const hasDone = sse.events.some((e) => e.type === 'done');
  const hasError = sse.events.some((e) => e.type === 'error');

  // 多轮任务推进判定：工具调用 >= 2 且均有结果，最终 done
  const multiStepOk = hasDone && !hasError && toolCallCount >= 2 && toolResultCount >= 2;
  record('长期任务多轮工具调用推进', multiStepOk,
    JSON.stringify({ toolCalls: toolCallCount, toolResults: toolResultCount, tools: sum.toolCalls.map((t) => t.toolName), types: sum.types, lastType: sum.lastType }));

  // 2.2 验证任务真实落盘：检查临时文件是否真实创建
  const fullTmp = path.join(__dirname, tmpDir);
  const aExists = fs.existsSync(path.join(fullTmp, 'a.txt'));
  const bExists = fs.existsSync(path.join(fullTmp, 'b.txt'));
  let aContent = '';
  if (aExists) {
    try { aContent = fs.readFileSync(path.join(fullTmp, 'a.txt'), 'utf-8'); } catch { /* 忽略 */ }
  }
  record('长期任务真实落盘验证', aExists && bExists, `a.txt存在=${aExists} b.txt存在=${bExists} a内容="${String(aContent).slice(0, 60)}"`);

  // 2.3 会话历史应包含多轮消息
  const get = await post(`${BASE}/ai/sessions/get`, { featureType: 'app', conversationId: convId }, 15000);
  const msgs = get.data?.data?.messages ?? [];
  record('长期任务会话历史记录', msgs.length >= 2, `${msgs.length} 条消息`);

  // 2.4 清理临时目录与临时会话
  rmrf(fullTmp);
  const clear = await post(`${BASE}/ai/sessions/clear`, { featureType: 'app', conversationId: convId }, 15000);
  record('长期任务清理（临时目录+会话）', clear.ok || clear.status === 200, `dir已删=${!fs.existsSync(fullTmp)}`);
}

// ============================================================================
// P3: 审批触发验证（未批准工具 → SSE 收到 tool-approval-request）
// ============================================================================
async function part3() {
  hr('P3: 审批触发验证（撤销 executeCommand 批准 → 命令任务触发审批）');

  // 3.1 撤销 executeCommand 批准，使其回到需要审批状态
  const remove = await post(`${BASE}/ai/approval-policy/manage`, { action: 'remove', toolName: 'executeCommand' }, 15000);
  const list = await post(`${BASE}/ai/approval-policy/manage`, { action: 'list' }, 15000);
  const tools = Array.isArray(list.data?.tools) ? list.data.tools : [];
  record('撤销 executeCommand 批准', remove.ok && !tools.includes('executeCommand'), `tools=${JSON.stringify(tools)}`);

  // 3.2 发起需要真实执行命令的任务 → 模型必须调用 executeCommand，触发审批
  const create = await post(`${BASE}/ai/sessions/create`, { featureType: 'app', title: 'REST-审批触发' }, 15000);
  const convId = create.data?.data?.session?.id ?? create.data?.data?.id;
  if (!convId) {
    record('审批触发会话创建', false, String(create.data));
    return;
  }
  record('审批触发会话创建', true, `id=${convId}`);

  // 任务要求真实落盘，模型必须执行命令/写文件（executeCommand 已撤销批准 → 应触发审批）
  const tmpDir = `tmp_approval_${Date.now()}`;
  const taskMsg = [
    `请使用 executeCommand 工具真实创建文件 d:\\code\\me\\yuan-platform\\scripts\\ai-rest-test\\${tmpDir}\\approval_test.txt，内容为 "approval-ok"，`,
    '然后使用 executeCommand 读取该文件内容并报告。注意：必须真实执行命令操作，不能只给文字说明。',
  ].join('');

  log('--- 发起命令任务（executeCommand 未批准，预期触发 tool-approval-request）---');
  const sse = await postSseUntil(`${BASE}/app/ai/chat`, {
    message: taskMsg,
    conversationId: convId,
    modelId: MODEL_DEFAULT,
    stream: true,
  }, 'tool-approval-request', 150000);

  // 3.3 验证审批触发事件
  const sum = summarizeEvents(sse.events);
  const approvalEvts = sse.events.filter((e) => e.type === 'tool-approval-request');
  const firstApproval = approvalEvts[0];
  const toolNames = sum.toolCalls.map((t) => t.toolName);
  record('审批触发 tool-approval-request 事件', approvalEvts.length >= 1,
    JSON.stringify({
      count: approvalEvts.length,
      toolName: firstApproval?.toolName ?? '',
      hasApprovalId: Boolean(firstApproval?.approvalId),
      approvalId: firstApproval?.approvalId ?? '',
      hasToolCallId: Boolean(firstApproval?.toolCallId),
      args: firstApproval?.providerMetadata?.args ?? firstApproval?.input ?? null,
      types: sum.types,
      tools: toolNames,
    }));

  // 诊断：若未触发，输出模型实际行为（是否调用了工具、是否直接 done）
  if (approvalEvts.length === 0) {
    log(`[诊断] 未触发审批，lastType=${sum.lastType}, 事件类型分布=${JSON.stringify(sum.types)}`);
    log(`[诊断] 实际工具调用=${JSON.stringify(toolNames)}`);
    log(`[诊断] 模型文本摘要=${sum.text.slice(0, 150)}`);
  }

  // 3.4 清理临时会话与残留临时目录（审批等待被 abort 打断后由服务端兜底收口）
  rmrf(path.join(__dirname, tmpDir));
  const clear = await post(`${BASE}/ai/sessions/clear`, { featureType: 'app', conversationId: convId }, 15000);
  record('审批触发会话清理', clear.ok || clear.status === 200, `status=${clear.status}`);
}

// ============================================================================
// P4: 审批策略清理（恢复 P0 基线）
// ============================================================================
async function part4(baseline) {
  hr('P4: 审批策略清理（恢复基线）');

  const list = await post(`${BASE}/ai/approval-policy/manage`, { action: 'list' }, 15000);
  const current = Array.isArray(list.data?.tools) ? list.data.tools : [];

  // 基线中存在但当前缺失的 → 补回
  for (const t of baseline) {
    if (!current.includes(t)) {
      await post(`${BASE}/ai/approval-policy/manage`, { action: 'add', toolName: t }, 15000);
    }
  }
  // 当前存在但基线中不存在的 → 移除（本次测试新增的）
  for (const t of current) {
    if (!baseline.includes(t)) {
      await post(`${BASE}/ai/approval-policy/manage`, { action: 'remove', toolName: t }, 15000);
    }
  }

  const list2 = await post(`${BASE}/ai/approval-policy/manage`, { action: 'list' }, 15000);
  const after = Array.isArray(list2.data?.tools) ? list2.data.tools : [];
  const restored = JSON.stringify(after) === JSON.stringify(baseline);
  record('审批策略恢复基线', restored, `基线=${JSON.stringify(baseline)} 当前=${JSON.stringify(after)}`);
}

// ============================================================================
// P5: agent-session 长期任务生命周期端点探测（aiRuntime/agentSession）
// ============================================================================
async function part5() {
  hr('P5: agent-session 长期任务生命周期端点探测');

  // 5.1 resolve：确定性 sessionId 生成（纯函数）
  const resolve = await post(`${BASE}/ai/agent-session/resolve`, { agentId: 'app', workspacePath: 'd:/code/me/yuan-platform' }, 15000);
  const sessionId = resolve.data?.data?.sessionId ?? '';
  record('resolve 会话 ID 生成', Boolean(sessionId), `sessionId=${sessionId}`);

  if (!sessionId) return;

  // 5.2 begin-turn：发起轮次（返回 turnId）
  const begin = await post(`${BASE}/ai/agent-session/begin-turn`, {
    sessionId,
    topicId: `agent-session-${sessionId}`,
    agentId: 'app',
    agentType: 'claude-code',
    userMessage: 'REST 长期任务生命周期探测',
  }, 20000);
  const turnId = begin.data?.data?.turnId;
  record('begin-turn 发起轮次', begin.data?.data?.success === true, `turnId=${turnId ?? '无'}`);

  // 5.3 enqueue-user-message：中途插入消息
  const enq = await post(`${BASE}/ai/agent-session/enqueue-user-message`, {
    sessionId,
    message: '第二条测试消息',
  }, 15000);
  record('enqueue-user-message 插入消息', enq.data?.data?.success === true, `status=${enq.status}`);

  // 5.4 mark-turn-terminal：收口轮次（paused）
  const mark = await post(`${BASE}/ai/agent-session/mark-turn-terminal`, {
    sessionId,
    status: 'paused',
  }, 15000);
  record('mark-turn-terminal 收口轮次', mark.data?.data?.success === true, `status=${mark.status}`);

  // 5.5 close-session：释放会话
  const close = await post(`${BASE}/ai/agent-session/close-session`, { sessionId }, 15000);
  record('close-session 释放会话', close.data?.data?.success === true, `status=${close.status}`);
}

// ============================================================================
// P6: scheduled-task（agent 长期任务调度）CRUD + trigger 端点探测
// ============================================================================
async function part6() {
  hr('P6: scheduled-task agent 长期任务调度端点探测');

  // 6.1 创建（禁用状态，避免调度器意外触发真实 agent 作业）
  const name = `rest-longtask-${Date.now()}`;
  const create = await post(`${BASE}/ai/scheduled-task/create`, {
    name,
    cron: '0 0 1 1 *',
    prompt: 'REST 长期任务调度探测',
    enabled: false,
  }, 15000);
  const taskId = create.data?.data?.id;
  record('scheduled-task create', Boolean(taskId), `id=${taskId ?? '无'}`);
  if (!taskId) return;

  // 6.2 list：确认创建
  const list = await post(`${BASE}/ai/scheduled-task/list`, {}, 15000);
  const tasks = Array.isArray(list.data?.data) ? list.data.data : [];
  const found = tasks.some((t) => t.id === taskId);
  record('scheduled-task list 可见', found, `tasks=${tasks.length}`);

  // 6.3 toggle：启用
  const toggle = await post(`${BASE}/ai/scheduled-task/toggle`, { id: taskId, enabled: true }, 15000);
  record('scheduled-task toggle 启用', toggle.data?.data?.ok === true, `status=${toggle.status}`);

  // 6.4 trigger：手动触发（端点可达性；agent 作业实际执行依赖环境）
  const trigger = await post(`${BASE}/ai/scheduled-task/trigger`, { id: taskId }, 30000);
  record('scheduled-task trigger 端点可达', trigger.status !== 500 && trigger.status !== null, `status=${trigger.status}`);

  // 6.5 delete：清理
  const del = await post(`${BASE}/ai/scheduled-task/delete`, { id: taskId }, 15000);
  record('scheduled-task delete 清理', del.data?.data?.ok === true, `status=${del.status}`);
}

// ============================================================================
// 主流程
// ============================================================================
async function main() {
  log('==========================================================');
  log('AI 长期任务执行 + 工具审批逻辑 REST 测试开始');
  log(`时间: ${new Date().toLocaleString('zh-CN')}`);
  log(`Base: ${BASE}`);
  log(`模型: ${MODEL_DEFAULT}`);
  log('==========================================================');

  const runPart = async (name, fn) => {
    try {
      await fn();
    } catch (e) {
      log(`[Part 异常] ${name}: ${e?.message ?? String(e)}`);
    }
  };

  let baseline = [];
  await runPart('P0', async () => { baseline = await part0(); });
  await runPart('P1', part1);
  await runPart('P2', part2);
  await runPart('P3', part3);
  await runPart('P4', () => part4(baseline));
  await runPart('P5', part5);
  await runPart('P6', part6);

  hr('测试结果汇总');
  log(`通过: ${stats.pass} 项`);
  log(`失败: ${stats.fail} 项`);
  if (stats.errors.length) {
    log('失败明细:');
    for (const e of stats.errors) log(`  - ${e}`);
  }

  // 写回 output.txt（追加模式）
  const outPath = path.join(__dirname, '..', '..', 'output.txt');
  try {
    fs.appendFileSync(outPath, '\n\n' + logLines.join('\n') + '\n');
    log(`\n日志已追加写入: ${outPath}`);
  } catch (e) {
    log(`写入 output.txt 失败: ${e.message}`);
  }

  log(`\n测试结束。通过=${stats.pass}, 失败=${stats.fail}`);
  process.exit(stats.fail > 0 ? 1 : 0);
}

main().catch((e) => {
  log('主流程异常:', e);
  process.exit(2);
});
