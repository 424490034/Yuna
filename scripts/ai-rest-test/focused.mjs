// ============================================================================
// 聚焦验证：sessions/clear（列表移除）+ plan 模式简化任务（更长超时）
// ============================================================================
const BASE = 'http://localhost:13114/api';
const MODEL_DEFAULT = 'custom-b2c9b1a7-3146-4fe7-b995-88d7d44c5729/deepseek-v4-flash';

async function post(url, body, timeoutMs = 30000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: ctrl.signal });
    const text = await res.text();
    let data = null;
    try { data = JSON.parse(text); } catch { data = text; }
    return { status: res.status, ok: res.ok, data };
  } catch (e) {
    return { status: null, ok: false, data: e.name === 'AbortError' ? 'TIMEOUT' : String(e) };
  } finally { clearTimeout(timer); }
}

async function postSse(url, body, timeoutMs = 240000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  const events = [];
  try {
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: ctrl.signal });
    if (!res.ok || !res.body) return { status: res.status, events, error: `HTTP ${res.status}` };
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
            try { events.push(JSON.parse(line.slice(6))); } catch { /* ignore */ }
          }
        }
      }
    }
    return { status: res.status, events };
  } catch (e) {
    return { status: null, events, error: e.name === 'AbortError' ? 'TIMEOUT' : String(e) };
  } finally { clearTimeout(timer); }
}

const summarize = (events) => {
  const types = {};
  for (const e of events) types[e.type] = (types[e.type] || 0) + 1;
  const last = events[events.length - 1];
  return { types, lastType: last?.type, lastContent: last?.type === 'error' ? last.message : undefined };
};

const log = (...a) => console.log(...a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x, null, 2))));

// ---- 1. sessions/clear 验证 ----
log('=== 1. sessions/clear 列表移除验证 ===');
const create = await post(`${BASE}/ai/sessions/create`, { featureType: 'app', title: 'REST-清理验证' }, 15000);
const tmpId = create.data?.data?.session?.id;
log('临时会话:', tmpId);

const chat = await postSse(`${BASE}/app/ai/chat`, {
  message: '你好，这条消息用于验证删除。',
  conversationId: tmpId,
  modelId: MODEL_DEFAULT,
  stream: true,
}, 90000);
log('chat done:', chat.events.some((e) => e.type === 'done'), 'error:', chat.error ?? '无');

const before = await post(`${BASE}/ai/sessions/list`, { featureType: 'app' }, 15000);
const inListBefore = before.data?.data?.sessions?.some((s) => s.id === tmpId);
log('clear 前在列表中:', inListBefore);

const clear = await post(`${BASE}/ai/sessions/clear`, { featureType: 'app', conversationId: tmpId }, 15000);
log('clear 响应:', clear.data);

const after = await post(`${BASE}/ai/sessions/list`, { featureType: 'app' }, 15000);
const inListAfter = after.data?.data?.sessions?.some((s) => s.id === tmpId);
log('clear 后在列表中:', inListAfter, '(期望 false)');

// ---- 2. plan 模式简化任务 ----
log('');
log('=== 2. plan 模式简化任务（240s 超时）===');
const planChat = await postSse(`${BASE}/app/ai/chat`, {
  message: '请用一句话说明 plan 模式（Claude Code 代理）的用途。',
  conversationId: tmpId,
  modelId: MODEL_DEFAULT,
  permissionMode: 'plan',
  stream: true,
}, 240000);
const d = summarize(planChat.events);
log('plan 结果:', JSON.stringify({ types: d.types, lastType: d.lastType, error: planChat.error, lastContent: d.lastContent }));
