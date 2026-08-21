/**
 * ai feature 扩展功能 REST 自动化测试（批次 1）
 *
 * 覆盖页面（features/ai）：
 * 1. PromptManager：/prompt/create|list|detail|update|delete
 * 2. KnowledgeBase：/ai/knowledge/*（分组/知识库/知识项 CRUD）
 * 3. AgentManager：/ai/subagent/*（自定义子智能体 CRUD）
 * 4. FeatureSettings：/ai/feature/list-settings|update-setting
 * 5. McpManager：/mcp/list-servers|add-server|remove-server
 * 6. Translate：/translate/history/* + /app/ai/translate（SSE 流式翻译 + 语言检测）
 * 7. Channels（只读）：/ai/channels/list|accounts|types|config
 * 8. Gateway（只读）：/ai/gateway/api-key/list|model-alias/list|usage/query
 * 9. LocalModel（只读）：/ai/local-model/status
 *
 * 策略：完整读写含破坏性，写操作自带清理（用后即删）
 * 运行：node tests/rest/ai-features.rest-test.mjs
 * 环境：AI_TEST_PORT 可覆盖端口（默认探测 13114 起）
 */

// 被测 nodeServer 端口范围（与 serverEnv.ts 一致）
const DEFAULT_PORT_START = 13114;
const DEFAULT_PORT_END = 13130;
const READY_PATH = '/api/ai/control/query';

// 汇总统计
const results = [];

/**
 * 断言并记录结果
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
async function postJson(port, path, body, timeoutMs = 20000) {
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
 * @returns {{ events: Array, terminal: 'done'|'error'|'timeout', timeout: boolean }}
 */
async function collectSse(port, path, body, timeoutMs = 60000) {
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
      // 按 \n\n 切分 SSE 帧
      let idx;
      while ((idx = buffer.indexOf('\n\n')) !== -1) {
        const frame = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 2);
        const event = { type: '', data: '' };
        for (const line of frame.split('\n')) {
          if (line.startsWith('event:')) event.type = line.slice(6).trim();
          else if (line.startsWith('data:')) event.data += line.slice(5).trim();
        }
        if (event.type) events.push(event);
        if (event.type === 'done' || event.type === 'error') {
          controller.abort();
          return { events, terminal: event.type, timeout: false };
        }
      }
    }
    return { events, terminal: 'timeout', timeout: true };
  } catch (err) {
    return { events: [], terminal: 'timeout', timeout: true, error: String(err) };
  } finally {
    clearTimeout(timer);
  }
}

// 运行时上下文（跨用例共享的临时 id）
const ctx = { promptId: null, kbId: null, groupId: null, subAgentId: null, mcpServerId: null, trId: null };

/**
 * 测试入口
 */
async function main() {
  const port = await resolvePort();
  if (!port) {
    console.error('未探测到可用的 nodeServer 端口，请先启动应用');
    process.exit(1);
  }
  console.log('========================================');
  console.log('ai feature 扩展功能 REST 自动化测试（批次 1）');
  console.log('========================================\n');
  console.log(`[环境] nodeServer 端口: ${port}\n`);

  // ============ 1. Prompt 管理 ============
  console.log('--- 1. PromptManager ---');
  const stamp = Date.now();
  // create
  {
    const r = await postJson(port, '/api/prompt/create', {
      title: `自动化测试-Prompt-${stamp}`,
      content: '这是一个用于自动化功能测试的 prompt 内容',
    });
    const ok = r.status === 200 && r.data?.data?.id;
    ctx.promptId = r.data?.data?.id;
    record('prompt-1 创建 prompt', ok, `id=${ctx.promptId ?? '无'}`);
  }
  // list
  {
    const r = await postJson(port, '/api/prompt/list', {});
    const found = Array.isArray(r.data?.data) && r.data.data.some((p) => p.id === ctx.promptId);
    record('prompt-2 列表包含新建 prompt', r.status === 200 && found, `listLen=${r.data?.data?.length ?? 0}`);
  }
  // update
  {
    const r = await postJson(port, '/api/prompt/update', {
      id: ctx.promptId,
      content: '更新后的 prompt 内容（自动化测试）',
    });
    record('prompt-3 更新 prompt', r.status === 200 && !!r.data?.data, '');
  }
  // detail
  {
    const r = await postJson(port, '/api/prompt/detail', { id: ctx.promptId });
    const ok = r.status === 200 && r.data?.data?.content?.includes('更新后');
    record('prompt-4 详情反映更新', ok, `contentLen=${r.data?.data?.content?.length ?? 0}`);
  }
  // delete
  {
    const r = await postJson(port, '/api/prompt/delete', { id: ctx.promptId });
    record('prompt-5 删除 prompt', r.status === 200 && r.data?.data?.ok === true, '');
  }
  // 参数校验：缺 title
  {
    const r = await postJson(port, '/api/prompt/create', { content: 'x' });
    record('prompt-6 缺 title 参数校验', r.status === 400 || r.status === 500 || (r.data?.code === 'VALIDATION_ERROR'), `status=${r.status}`);
  }

  // ============ 2. 知识库 ============
  console.log('\n--- 2. KnowledgeBase ---');
  // group create
  {
    const r = await postJson(port, '/api/ai/knowledge/group/create', { name: `自动化测试分组-${stamp}` });
    ctx.groupId = r.data?.data?.id ?? r.data?.id;
    record('kb-1 创建分组', r.status === 200 && !!ctx.groupId, `groupId=${ctx.groupId ?? '无'}`);
  }
  // group list（返回顶层数组）
  {
    const r = await postJson(port, '/api/ai/knowledge/group/list', {});
    const found = Array.isArray(r.data) && r.data.some((g) => g.id === ctx.groupId);
    record('kb-2 分组列表包含新建分组', r.status === 200 && found, `groups=${Array.isArray(r.data) ? r.data.length : 0}`);
  }
  // knowledge create
  {
    const r = await postJson(port, '/api/ai/knowledge/create', {
      name: `自动化测试知识库-${stamp}`,
      rootPath: `C:\\__rest_test_kb_${stamp}`,
      description: '自动化测试创建的知识库',
    });
    ctx.kbId = r.data?.data?.id ?? r.data?.id;
    record('kb-3 创建知识库', r.status === 200 && !!ctx.kbId, `kbId=${ctx.kbId ?? '无'}`);
  }
  // knowledge list
  {
    const r = await postJson(port, '/api/ai/knowledge/list', {});
    const found = Array.isArray(r.data?.list) && r.data.list.some((k) => k.id === ctx.kbId);
    record('kb-4 知识库列表包含新建', r.status === 200 && found, `total=${r.data?.total ?? 0}`);
  }
  // knowledge detail（返回顶层对象）
  {
    const r = await postJson(port, '/api/ai/knowledge/detail', { id: ctx.kbId });
    record('kb-5 知识库详情', r.status === 200 && r.data?.id === ctx.kbId, `name=${r.data?.name ?? '无'} | raw=${r.raw.slice(0, 300)}`);
  }
  // knowledge edit
  {
    const r = await postJson(port, '/api/ai/knowledge/edit', { id: ctx.kbId, description: '已编辑的描述' });
    record('kb-6 编辑知识库', r.status === 200, '');
  }
  // item add（note 类型）
  {
    const r = await postJson(port, '/api/ai/knowledge/item/add', {
      baseId: ctx.kbId,
      source: 'note',
      name: `测试知识项-${stamp}`,
      noteContent: '这是一个自动化测试的知识项内容',
    });
    record('kb-7 添加知识项', r.status === 200 && !!r.data?.itemId, `itemId=${r.data?.itemId ?? '无'} | raw=${r.raw.slice(0, 300)}`);
  }
  // item list
  {
    const r = await postJson(port, '/api/ai/knowledge/item/list', { baseId: ctx.kbId });
    const found = Array.isArray(r.data?.list) && r.data.list.some((i) => i.baseId === ctx.kbId);
    record('kb-8 知识项列表', r.status === 200 && found, `items=${r.data?.list?.length ?? 0}`);
  }
  // knowledge del
  {
    const r = await postJson(port, '/api/ai/knowledge/del', { id: ctx.kbId });
    record('kb-9 删除知识库', r.status === 200, '');
  }
  // group delete（清理分组）
  if (ctx.groupId) {
    const r = await postJson(port, '/api/ai/knowledge/group/delete', { id: ctx.groupId });
    record('kb-10 清理测试分组', r.status === 200, '');
  }

  // ============ 3. 子智能体 ============
  console.log('\n--- 3. AgentManager (subagent) ---');
  // list
  {
    const r = await postJson(port, '/api/ai/subagent/list', {});
    const ok = r.status === 200 && (Array.isArray(r.data?.agents) || Array.isArray(r.data?.data?.agents));
    record('sub-1 子智能体列表结构', ok, `agents=${Array.isArray(r.data?.agents) ? r.data.agents.length : '?'}`);
  }
  // create（slug 仅允许小写字母/数字/连字符，返回顶层 agent 含 id "custom:xxx"）
  {
    const r = await postJson(port, '/api/ai/subagent/create', {
      name: `测试子智能体-${stamp}`,
      slug: `rest-test-${stamp}`,
      systemPrompt: '你是用于自动化测试的子智能体',
      whenToCall: '当用户请求测试时调用',
    });
    ctx.subAgentId = r.data?.id ?? r.data?.agent?.id ?? r.data?.data?.id ?? null;
    record('sub-2 创建子智能体', r.status === 200 && !!ctx.subAgentId, `agentId=${ctx.subAgentId ?? '无'} | raw=${r.raw.slice(0, 300)}`);
  }
  // update
  if (ctx.subAgentId) {
    const r = await postJson(port, '/api/ai/subagent/update', {
      agentId: ctx.subAgentId,
      patch: { name: `测试子智能体-改名-${stamp}` },
    });
    record('sub-3 更新子智能体', r.status === 200, '');
  }
  // delete
  if (ctx.subAgentId) {
    const r = await postJson(port, '/api/ai/subagent/delete', { agentId: ctx.subAgentId });
    record('sub-4 删除子智能体', r.status === 200 && (r.data?.success === true || r.data?.ok === true), `status=${r.status}`);
  }
  // 参数校验：缺 slug
  {
    const r = await postJson(port, '/api/ai/subagent/create', {
      name: 'x',
      systemPrompt: 'x',
      whenToCall: 'x',
    });
    record('sub-5 缺 slug 参数校验', r.status === 400 || r.status === 500 || r.data?.code, `status=${r.status}`);
  }

  // ============ 4. Feature 设置 ============
  console.log('\n--- 4. FeatureSettings ---');
  let featSnapshot = null;
  {
    const r = await postJson(port, '/api/ai/feature/list-settings', {});
    const ok = r.status === 200 && Array.isArray(r.data?.data?.features ?? r.data?.features);
    featSnapshot = r.data?.data?.features ?? r.data?.features ?? [];
    record('feat-1 功能开关列表', ok, `features=${featSnapshot.length}`);
  }
  if (featSnapshot.length) {
    const first = featSnapshot[0];
    const r = await postJson(port, '/api/ai/feature/update-setting', {
      name: first.name,
      enabled: first.enabled,
    });
    record('feat-2 更新功能开关（保持原值）', r.status === 200 && r.data?.data?.ok === true, `name=${first.name}`);
  }

  // ============ 5. MCP ============
  console.log('\n--- 5. McpManager ---');
  {
    const r = await postJson(port, '/api/mcp/list-servers', {});
    const ok = r.status === 200 && (Array.isArray(r.data?.servers) || Array.isArray(r.data?.data?.servers));
    record('mcp-1 服务器列表', ok, `servers=${Array.isArray(r.data?.servers) ? r.data.servers.length : '?'}`);
  }
  {
    const r = await postJson(port, '/api/mcp/add-server', {
      name: `测试MCP-${stamp}`,
      transport: 'inMemory',
      autoStart: false,
      autoApproveTools: [],
      disabledTools: [],
      disabledAutoApproveTools: [],
      isTrusted: false,
      sortOrder: 999,
      isActive: false,
      shareWithOpenclaw: false,
    });
    ctx.mcpServerId = r.data?.serverId ?? r.data?.data?.serverId;
    record('mcp-2 新增 inMemory 服务器', r.status === 200 && !!ctx.mcpServerId, `serverId=${ctx.mcpServerId ?? '无'}`);
  }
  if (ctx.mcpServerId) {
    const r = await postJson(port, '/api/mcp/remove-server', { serverId: ctx.mcpServerId });
    record('mcp-3 删除服务器', r.status === 200 && r.data?.data?.ok === true, '');
  }

  // ============ 6. 翻译历史 ============
  console.log('\n--- 6. Translate ---');
  {
    const r = await postJson(port, '/api/translate/history/add', {
      sourceText: 'Hello World',
      targetText: '你好，世界',
      sourceLanguage: 'en',
      targetLanguage: 'zh',
    });
    ctx.trId = r.data?.id ?? r.data?.data?.id;
    record('tr-1 添加翻译历史', r.status === 200 && !!ctx.trId, `id=${ctx.trId ?? '无'}`);
  }
  {
    const r = await postJson(port, '/api/translate/history/list', {});
    const found = Array.isArray(r.data?.data?.list) && r.data.data.list.some((h) => h.id === ctx.trId);
    record('tr-2 翻译历史列表', r.status === 200 && found, `count=${r.data?.data?.list?.length ?? 0}`);
  }
  if (ctx.trId) {
    const r = await postJson(port, '/api/translate/history/delete', { id: ctx.trId });
    record('tr-3 删除翻译历史', r.status === 200 && r.data?.data?.success === true, '');
  }
  {
    const r = await postJson(port, '/api/translate/history/clear', {});
    record('tr-4 清空翻译历史', r.status === 200 && r.data?.data?.success === true, '');
  }

  // ============ 7. 翻译（SSE） ============
  console.log('\n--- 7. Translate (SSE) ---');
  {
    const sse = await collectSse(port, '/api/app/ai/translate', {
      text: '今天天气很好，适合出去散步。',
      targetLanguage: 'zh',
      sourceLanguage: 'zh',
    }, 60000);
    const textDeltas = sse.events.filter((e) => e.type === 'text-delta').map((e) => JSON.parse(e.data || '{}')?.text ?? JSON.parse(e.data || '{}')?.content ?? '').join('');
    record('translate-1 SSE 流式翻译', sse.terminal === 'done' && textDeltas.length > 0, `terminal=${sse.terminal}, textLen=${textDeltas.length}`);
  }
  {
    const r = await postJson(port, '/api/app/ai/translate', { text: '这是一个中文句子', detectOnly: true }, 30000);
    const code = typeof r.raw === 'string' && r.raw.trim();
    record('translate-2 语言检测 detectOnly', r.status === 200 && !!code, `detect=${code ?? '无'}`);
  }

  // ============ 8. Channels（只读） ============
  console.log('\n--- 8. Channels（只读） ---');
  {
    const r = await postJson(port, '/api/ai/channels/list', {});
    record('ch-1 渠道列表', r.status === 200, `status=${r.status}`);
  }
  {
    const r = await postJson(port, '/api/ai/channels/types', {});
    record('ch-2 渠道类型', r.status === 200, `status=${r.status}`);
  }
  {
    const r = await postJson(port, '/api/ai/channels/accounts', {});
    record('ch-3 渠道账号', r.status === 200, `status=${r.status}`);
  }

  // ============ 9. Gateway（只读） ============
  console.log('\n--- 9. Gateway（只读） ---');
  {
    const r = await postJson(port, '/api/ai/gateway/api-key/list', {});
    record('gw-1 API Key 列表', r.status === 200, `status=${r.status}`);
  }
  {
    const r = await postJson(port, '/api/ai/gateway/model-alias/list', {});
    record('gw-2 模型别名列表', r.status === 200, `status=${r.status}`);
  }

  // ============ 10. LocalModel（只读） ============
  console.log('\n--- 10. LocalModel（只读） ---');
  {
    const r = await postJson(port, '/api/ai/local-model/status', { kind: 'embedding' });
    record('lm-1 本地模型状态', r.status === 200 && typeof r.data?.status === 'string', `status=${r.data?.status ?? '无'}`);
  }

  // ============ 汇总 ============
  console.log('\n========================================');
  console.log('测试汇总');
  console.log('========================================');
  const passed = results.filter((x) => x.ok).length;
  for (const x of results) {
    console.log(`  [${x.ok ? 'PASS' : 'FAIL'}] ${x.name}${x.detail ? ` — ${x.detail}` : ''}`);
  }
  console.log(`\n通过 ${passed} / ${results.length}，失败 ${results.length - passed}`);
  process.exit(passed === results.length ? 0 : 1);
}

main().catch((err) => {
  console.error('测试脚本异常:', err);
  process.exit(1);
});
