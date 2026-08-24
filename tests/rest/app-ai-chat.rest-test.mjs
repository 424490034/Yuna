/**
 * App AI（OperatingFloor）对话逻辑 REST 自动化测试
 *
 * 覆盖对象：
 * - 渲染层：features/ai/pages/OperatingFloor/hooks/useAppAiPanel.ts（useAiChat + fetchAppAiStream）
 * - 后端：src/main/utils/aiRuntime（AppAiAgent / SessionManager）+ nodeServer 对应路由
 *
 * 测试场景：
 * 1. 会话 CRUD（featureType=app）：create / list / get / rename / clear
 * 2. 模型调用（SSE 流式）：/api/app/ai/chat stream=true，校验 done + text-delta
 * 3. 消息持久化：/api/ai/sessions/get 校验 user/assistant 消息落库
 * 4. 模型调用（非流式）：/api/app/ai/chat stream=false，校验 JSON events
 * 5. 重新生成回复（regenerate）：携带 parentAnchorId 再次调用，观察分支行为
 * 6. 对话删除 + 重新生成：clear 后新建会话并再次调用模型
 * 7. skills 工具调用：模型在对话中调用 skills 工具（mcp__skills__skills）
 * 8. mcp 工具调用：模型在对话中调用 memory 工具（mcp:memory）
 *
 * 运行：node tests/rest/app-ai-chat.rest-test.mjs
 * 环境：AI_TEST_PORT 可覆盖端口（默认探测 13114 起）
 */

import { spawn } from 'node:child_process';

// 被测 nodeServer 端口范围（与 serverEnv.ts 一致）
const DEFAULT_PORT_START = 13114;
const DEFAULT_PORT_END = 13130;
const READY_PATH = '/api/ai/control/query';

// 汇总统计
const results = [];

/**
 * 断言并记录结果
 * @param name 测试名称
 * @param ok 是否通过
 * @param detail 细节说明
 */
function record(name, ok, detail = '') {
  results.push({ name, ok, detail });
  const mark = ok ? 'PASS' : 'FAIL';
  console.log(`[${mark}] ${name}${detail ? ` — ${detail}` : ''}`);
}

/**
 * 探测端口上 nodeServer 是否就绪
 */
async function probePort(port) {
  try {
    const res = await fetch(`http://127.0.0.1:${port}${READY_PATH}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
      signal: AbortSignal.timeout(2000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * 解析被测端口
 */
async function resolvePort() {
  const explicit = Number(process.env.AI_TEST_PORT);
  if (Number.isInteger(explicit) && explicit > 0) {
    if (await probePort(explicit)) return explicit;
    console.warn(`AI_TEST_PORT=${explicit} 未就绪，回退探测默认端口`);
  }
  for (let p = DEFAULT_PORT_START; p <= DEFAULT_PORT_END; p += 1) {
    if (await probePort(p)) return p;
  }
  return null;
}

/**
 * POST JSON 到 nodeServer
 */
async function postJson(port, path, body, timeoutMs = 15000) {
  const url = path.startsWith('http') ? path : `http://127.0.0.1:${port}${path.startsWith('/api') ? path : `/api${path}`}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const raw = await res.text();
  let data = raw;
  try {
    data = JSON.parse(raw);
  } catch {
    // 非 JSON（如 SSE 首包）保留原文
  }
  return { status: res.status, data, raw };
}

/**
 * 收集 SSE 事件直到终止事件或超时
 * 遇到 tool-approval-request 时主动中止（避免无限等待审批导致挂起）
 * @returns {{ events: Array, terminal: 'done'|'error'|'timeout'|'approval', timeout: boolean }}
 */
async function collectSse(port, path, body, timeoutMs = 120000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const url = path.startsWith('http') ? path : `http://127.0.0.1:${port}${path.startsWith('/api') ? path : `/api${path}`}`;
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!res.body) return { events: [], terminal: 'timeout', timeout: true };
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    const events = [];
    let buffer = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let boundary = buffer.indexOf('\n\n');
      while (boundary !== -1) {
        const chunk = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);
        const evt = parseSseChunk(chunk);
        if (evt) {
          events.push(evt);
          if (evt.type === 'tool-approval-request') {
            controller.abort();
            return { events, terminal: 'approval', timeout: false };
          }
          if (evt.type === 'done' || evt.type === 'error') {
            return { events, terminal: evt.type, timeout: false };
          }
        }
        boundary = buffer.indexOf('\n\n');
      }
    }
    return { events, terminal: 'timeout', timeout: true };
  } catch {
    return { events: [], terminal: 'timeout', timeout: true };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 解析单个 SSE 块（event:/data: 格式）
 */
function parseSseChunk(chunk) {
  let type = '';
  let dataRaw = '';
  for (const line of chunk.split('\n')) {
    if (line.startsWith('event:')) {
      type = line.slice('event:'.length).trim();
    } else if (line.startsWith('data:')) {
      dataRaw += line.slice('data:'.length).trim();
    }
  }
  if (!type) return null;
  let data = dataRaw;
  try {
    data = JSON.parse(dataRaw);
  } catch {
    // data 非 JSON 时保留原文
  }
  return { type, ...(data && typeof data === 'object' ? data : {}) };
}

/**
 * 汇总文本：拼接 text-delta 事件内容
 */
function collectText(events) {
  return events
    .filter((e) => e.type === 'text-delta' && typeof e.content === 'string')
    .map((e) => e.content)
    .join('');
}

/**
 * 清理测试会话（app featureType）
 */
async function cleanup(port, ids) {
  for (const id of ids) {
    if (!id) continue;
    await postJson(port, '/api/ai/sessions/clear', { featureType: 'app', conversationId: id }, 10000).catch(() => {});
  }
}

/**
 * 等待目标会话在会话列表中消失（clear 后异步清理兜底）
 */
async function waitSessionGone(port, id, timeoutMs = 10000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const { data } = await postJson(port, '/api/ai/sessions/list', { featureType: 'app' }, 10000);
    const sessions = data?.data?.sessions ?? [];
    if (!sessions.some((s) => s?.id === id)) return true;
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}

/**
 * 主测试流程
 */
async function main() {
  console.log('========================================');
  console.log('App AI（OperatingFloor）对话逻辑 REST 测试');
  console.log('========================================\n');

  const port = await resolvePort();
  if (port === null) {
    console.error('无法连上 nodeServer。请先启动应用（pnpm run dev / pnpm start），或用 AI_TEST_PORT 指定端口。');
    process.exit(2);
  }
  console.log(`[环境] nodeServer 端口: ${port}\n`);

  const createdIds = [];

  // ---------- 1. 会话 CRUD（featureType=app） ----------
  console.log('--- 1. 会话 CRUD（featureType=app） ---');
  try {
    // create
    const created = await postJson(port, '/api/ai/sessions/create', {
      featureType: 'app',
      title: `TEST_AppAI_${Date.now()}`,
    }, 15000);
    const sessionId = created.data?.data?.session?.id ?? '';
    createdIds.push(sessionId);
    record('sessions/create', created.status === 200 && !!sessionId, `id=${sessionId || '(空)'}`);

    // list
    const listed = await postJson(port, '/api/ai/sessions/list', { featureType: 'app' }, 15000);
    const sessions = listed.data?.data?.sessions ?? [];
    record('sessions/list', listed.status === 200 && Array.isArray(sessions), `count=${sessions.length}`);

    // get
    const got = await postJson(port, '/api/ai/sessions/get', {
      featureType: 'app',
      conversationId: sessionId,
    }, 15000);
    record('sessions/get', got.status === 200 && got.data?.data?.meta?.id === sessionId);

    // rename
    const renamed = await postJson(port, '/api/ai/sessions/rename', {
      featureType: 'app',
      conversationId: sessionId,
      title: 'TEST_AppAI_重命名',
    }, 15000);
    record('sessions/rename', renamed.status === 200 && renamed.data?.data?.success === true);

    // clear（清理当前会话，验证删除）
    const cleared = await postJson(port, '/api/ai/sessions/clear', {
      featureType: 'app',
      conversationId: sessionId,
    }, 15000);
    record('sessions/clear', cleared.status === 200 && cleared.data?.data?.success === true);
  } catch (err) {
    record('会话 CRUD', false, String(err.message ?? err));
  }
  console.log('');

  // ---------- 2. 模型调用（SSE 流式，对齐 fetchAppAiStream） ----------
  console.log('--- 2. 模型调用（SSE 流式） ---');
  let streamConvId = '';
  let streamReply = '';
  let streamEvents = [];
  try {
    const created = await postJson(port, '/api/ai/sessions/create', {
      featureType: 'app',
      title: 'TEST_AppAI_流式',
    }, 15000);
    streamConvId = created.data?.data?.session?.id ?? '';
    createdIds.push(streamConvId);

    const sse = await collectSse(port, '/api/app/ai/chat', {
      message: '你好，请用一句话介绍你自己。',
      conversationId: streamConvId,
      stream: true,
    }, 120000);
    streamEvents = sse.events;
    streamReply = collectText(sse.events);
    const hasDone = sse.events.some((e) => e.type === 'done');
    const hasText = streamReply.length > 0;
    const tokenUsage = sse.events.find((e) => e.type === 'token-usage');
    record('app/ai/chat 流式', hasDone && hasText, `terminal=${sse.terminal}, textLen=${streamReply.length}, tokenUsage=${!!tokenUsage}`);
    record('SSE 事件合法（已知类型 + done）', sse.events.every((e) => ['text-delta', 'think', 'tool-call', 'tool-result', 'tool-approval-request', 'token-usage', 'done', 'error'].includes(e.type)), `events=${sse.events.length}`);
  } catch (err) {
    record('app/ai/chat 流式', false, String(err.message ?? err));
  }
  console.log('');

  // ---------- 3. 消息持久化 ----------
  console.log('--- 3. 消息持久化（sessions/get 回读 DB） ---');
  try {
    if (streamConvId) {
      const got = await postJson(port, '/api/ai/sessions/get', {
        featureType: 'app',
        conversationId: streamConvId,
      }, 15000);
      const messages = got.data?.data?.messages ?? [];
      const userCount = messages.filter((m) => m.role === 'user').length;
      const assistantCount = messages.filter((m) => m.role === 'assistant').length;
      const hasAssistantContent = messages.some((m) => m.role === 'assistant' && (m.content?.length ?? 0) > 0);
      record('消息落库（user+assistant）', got.status === 200 && userCount >= 1 && assistantCount >= 1 && hasAssistantContent,
        `user=${userCount}, assistant=${assistantCount}`);
    } else {
      record('消息落库（user+assistant）', false, '无可用会话，跳过');
    }
  } catch (err) {
    record('消息落库（user+assistant）', false, String(err.message ?? err));
  }
  console.log('');

  // ---------- 4. 模型调用（非流式 batch） ----------
  console.log('--- 4. 模型调用（非流式 batch，stream=false） ---');
  try {
    const batchConv = createdIds[0] || streamConvId;
    const body = { message: '请用一句话回复：1+1 等于几？', conversationId: batchConv || undefined, stream: false };
    const res = await postJson(port, '/api/app/ai/chat', body, 90000);
    const events = res.data?.data?.events ?? [];
    const hasDone = events.some((e) => e.type === 'done');
    const batchText = collectText(events);
    record('app/ai/chat 非流式', res.status === 200 && hasDone, `events=${events.length}, textLen=${batchText.length}`);
  } catch (err) {
    record('app/ai/chat 非流式', false, String(err.message ?? err));
  }
  console.log('');

  // ---------- 5. 重新生成回复（regenerate，携带 parentAnchorId） ----------
  console.log('--- 5. 重新生成回复（regenerate / parentAnchorId） ---');
  try {
    let convId = streamConvId;
    if (!convId) {
      const created = await postJson(port, '/api/ai/sessions/create', { featureType: 'app', title: 'TEST_AppAI_regenerate' }, 15000);
      convId = created.data?.data?.session?.id ?? '';
      createdIds.push(convId);
    }
    // 首轮对话
    await collectSse(port, '/api/app/ai/chat', {
      message: '请回复：你好，这是第一轮。',
      conversationId: convId,
      stream: true,
    }, 120000);
    // 回读消息，取最后一条 assistant 消息作为 parentAnchor
    const got = await postJson(port, '/api/ai/sessions/get', { featureType: 'app', conversationId: convId }, 15000);
    const messages = got.data?.data?.messages ?? [];
    const lastAssistant = [...messages].reverse().find((m) => m.role === 'assistant');
    const beforeCount = messages.length;

    // 模拟前端 regenerateLast：携带 parentAnchorId 重新发送同一用户消息
    const regenerateBody = {
      message: '请重新回复：你好，这是第一轮。',
      conversationId: convId,
      stream: true,
      parentAnchorId: lastAssistant?.id ?? '',
    };
    const sse = await collectSse(port, '/api/app/ai/chat', regenerateBody, 120000);
    const reply2 = collectText(sse.events);
    const hasDone2 = sse.events.some((e) => e.type === 'done');

    // 回读第二次结果
    const got2 = await postJson(port, '/api/ai/sessions/get', { featureType: 'app', conversationId: convId }, 15000);
    const messages2 = got2.data?.data?.messages ?? [];
    const afterCount = messages2.length;

    record('regenerate 再次调用成功', hasDone2 && reply2.length > 0, `textLen=${reply2.length}`);
    record('regenerate 分支关联（parentId=parentAnchorId）',
      afterCount > beforeCount && messages2.some((m) => m.role === 'assistant' && m.parentId === lastAssistant?.id),
      `before=${beforeCount}, after=${afterCount}`);
  } catch (err) {
    record('regenerate', false, String(err.message ?? err));
  }
  console.log('');

  // ---------- 6. 对话删除 + 重新生成 ----------
  console.log('--- 6. 对话删除 + 重新生成 ---');
  try {
    // 删除会话
    let convId = streamConvId;
    if (!convId) {
      const created = await postJson(port, '/api/ai/sessions/create', { featureType: 'app', title: 'TEST_AppAI_del' }, 15000);
      convId = created.data?.data?.session?.id ?? '';
      createdIds.push(convId);
    }
    const del = await postJson(port, '/api/ai/sessions/clear', { featureType: 'app', conversationId: convId }, 15000);
    const gone = await waitSessionGone(port, convId);
    record('删除会话（clear 后列表移除）', del.status === 200 && gone, `gone=${gone}`);

    // 重新生成（新建会话 + 再次模型调用）
    const recreated = await postJson(port, '/api/ai/sessions/create', {
      featureType: 'app',
      title: 'TEST_AppAI_重新生成',
    }, 15000);
    const newId = recreated.data?.data?.session?.id ?? '';
    createdIds.push(newId);
    const sse = await collectSse(port, '/api/app/ai/chat', {
      message: '这是重建后的对话，请回复：OK',
      conversationId: newId,
      stream: true,
    }, 120000);
    const reply = collectText(sse.events);
    const hasDone = sse.events.some((e) => e.type === 'done');
    record('重新生成（新会话 + 模型调用）', hasDone && reply.length > 0, `newId=${newId}, textLen=${reply.length}`);
  } catch (err) {
    record('对话删除+重新生成', false, String(err.message ?? err));
  }
  console.log('');

  // ---------- 7. skills 工具调用 ----------
  console.log('--- 7. skills 工具调用（模型在对话中调用 skills 工具） ---');
  try {
    // 前置：确认 skills 内置 MCP server 已连接且工具已注册
    const skillsServers = await postJson(port, '/api/mcp/list-servers', {}, 15000);
    const skillServer = (skillsServers.data?.data?.servers ?? []).find(
      (s) => (s?.name ?? s?.serverId ?? '').toLowerCase().includes('skill'),
    );
    const skillToolName = `mcp__${skillServer?.name ?? 'skills'}__skills`;
    const skillTools = skillServer
      ? await postJson(port, '/api/mcp/list-tools', { serverId: skillServer.id ?? skillServer.serverId }, 30000)
      : { data: { tools: [] } };
    const skillToolsRegistered = (skillTools.data?.data?.tools ?? []).map((t) => t?.name);
    record('skills server 已连接且 skills 工具已注册', !!skillServer && skillToolsRegistered.includes('skills'),
      `tools=${skillToolsRegistered.join(',') || '无'}`);

    const skillConv = (await postJson(port, '/api/ai/sessions/create', { featureType: 'app', title: 'TEST_AppAI_skills' }, 15000)).data?.data?.session?.id ?? '';
    createdIds.push(skillConv);
    const sse = await collectSse(port, '/api/app/ai/chat', {
      message: `请调用 ${skillToolName} 工具（即 MCP 的 skills 技能管理工具）执行 action=list 操作，查看当前可用的技能列表，并把结果告诉我。请务必实际调用该工具。`,
      conversationId: skillConv,
      stream: true,
    }, 180000);
    const toolCalls = sse.events.filter((e) => e.type === 'tool-call');
    const skillCalls = toolCalls.filter((e) => String(e.toolName ?? '').toLowerCase().includes('skill'));
    const toolResults = sse.events.filter((e) => e.type === 'tool-result');
    const approvalReqs = sse.events.filter((e) => e.type === 'tool-approval-request');
    const allToolNames = toolCalls.map((e) => e.toolName).join(',') || '无';
    record('skills 工具被模型调用（tool-call 含 skill）', skillCalls.length > 0,
      `toolCalls=${toolCalls.length} [${allToolNames}], toolResults=${toolResults.length}, approvals=${approvalReqs.length}`);
    if (approvalReqs.length > 0) {
      record('skills 工具审批流', true, '模型已选中 skills 工具，出现 tool-approval-request（等待用户审批，流被测试中止）');
    }
  } catch (err) {
    record('skills 工具调用', false, String(err.message ?? err));
  }
  console.log('');

  // ---------- 8. mcp 工具调用 ----------
  console.log('--- 8. mcp 工具调用（模型在对话中调用 memory 工具） ---');
  try {
    // 前置：确认 memory 内置 MCP server 已连接且工具已注册
    const memServers = await postJson(port, '/api/mcp/list-servers', {}, 15000);
    const memServer = (memServers.data?.data?.servers ?? []).find(
      (s) => (s?.name ?? s?.serverId ?? '').toLowerCase().includes('memory'),
    );
    const memTools = memServer
      ? await postJson(port, '/api/mcp/list-tools', { serverId: memServer.id ?? memServer.serverId }, 30000)
      : { data: { tools: [] } };
    const memToolNames = (memTools.data?.data?.tools ?? []).map((t) => t?.name);
    record('memory server 已连接且工具已注册', !!memServer && memToolNames.includes('read_graph'),
      `tools=${memToolNames.join(',') || '无'}`);

    const mcpConv = (await postJson(port, '/api/ai/sessions/create', { featureType: 'app', title: 'TEST_AppAI_mcp' }, 15000)).data?.data?.session?.id ?? '';
    createdIds.push(mcpConv);
    const sse = await collectSse(port, '/api/app/ai/chat', {
      message: '请调用 mcp__memory__read_graph 工具（即 MCP 的 memory 记忆工具）读取当前记忆图谱，并把读取到的内容告诉我。请务必实际调用该工具。',
      conversationId: mcpConv,
      stream: true,
    }, 180000);
    const toolCalls = sse.events.filter((e) => e.type === 'tool-call');
    const memoryCalls = toolCalls.filter((e) => {
      const name = String(e.toolName ?? '');
      return name.toLowerCase().includes('memory') || name.toLowerCase().includes('read_graph') || name.toLowerCase().includes('search_nodes');
    });
    const toolResults = sse.events.filter((e) => e.type === 'tool-result');
    const approvalReqs = sse.events.filter((e) => e.type === 'tool-approval-request');
    const allToolNames = toolCalls.map((e) => e.toolName).join(',') || '无';
    record('memory 工具被模型调用（tool-call 含 memory）', memoryCalls.length > 0,
      `toolCalls=${toolCalls.length} [${allToolNames}], toolResults=${toolResults.length}, approvals=${approvalReqs.length}`);
    if (approvalReqs.length > 0) {
      record('memory 工具审批流', true, '模型已选中 memory 工具，出现 tool-approval-request（等待用户审批，流被测试中止）');
    }
  } catch (err) {
    record('mcp 工具调用', false, String(err.message ?? err));
  }
  console.log('');

  // ---------- 9. skills / mcp 管理面 REST ----------
  console.log('--- 9. skills / mcp 管理面 REST 端点 ---');
  try {
    const skills = await postJson(port, '/api/skill-manager/list', {}, 15000);
    const bundled = skills.data?.data?.bundledSkills ?? [];
    record('skill-manager/list', skills.status === 200, `bundledSkills=${Array.isArray(bundled) ? bundled.length : '?'}`);

    const mcpServers = await postJson(port, '/api/mcp/list-servers', {}, 15000);
    const servers = mcpServers.data?.data?.servers ?? [];
    const builtinNames = servers.map((s) => s?.name ?? s?.serverId ?? '');
    record('mcp/list-servers', mcpServers.status === 200 && Array.isArray(servers),
      `servers=${builtinNames.slice(0, 8).join(',')}${builtinNames.length > 8 ? '...' : ''}`);

    // mcp/list-tools 需要 serverId，先取第一个已连接 server
    const firstServer = servers[0];
    let mcpToolsCheck = true;
    let mcpToolsDetail = '无 server 可查';
    if (firstServer) {
      const sid = firstServer.id ?? firstServer.serverId;
      const mcpTools = await postJson(port, '/api/mcp/list-tools', { serverId: sid }, 30000);
      const toolList = mcpTools.data?.data?.tools ?? [];
      mcpToolsCheck = mcpTools.status === 200 && toolList.length > 0;
      mcpToolsDetail = `server=${sid}, tools=${toolList.map((t) => t?.name).join(',')}`;
    }
    record('mcp/list-tools（按 serverId）', mcpToolsCheck, mcpToolsDetail);
  } catch (err) {
    record('skills/mcp 管理面', false, String(err.message ?? err));
  }
  console.log('');

  // ---------- 清理 ----------
  await cleanup(port, createdIds);

  // ---------- 汇总 ----------
  console.log('========================================');
  console.log('测试汇总');
  console.log('========================================');
  const passed = results.filter((r) => r.ok).length;
  const failed = results.filter((r) => !r.ok).length;
  for (const r of results) {
    console.log(`  [${r.ok ? 'PASS' : 'FAIL'}] ${r.name}${r.detail ? ` — ${r.detail}` : ''}`);
  }
  console.log(`\n通过 ${passed} / ${results.length}，失败 ${failed}`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error('测试执行异常:', err);
  process.exit(1);
});
