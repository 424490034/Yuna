// 诊断：P3 场景复现 —— executeCommand 未批准时是否触发审批 + 是否真实执行
// 目的：确认审批判定链路（createNeedsApproval / isApprovalGated）对 executeCommand 的实际行为
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BASE = 'http://localhost:13114/api';
const MODEL_DEFAULT = 'custom-b2c9b1a7-3146-4fe7-b995-88d7d44c5729/deepseek-v4-flash';

async function post(url, body, timeoutMs = 20000) {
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
    try { data = JSON.parse(text); } catch { data = text; }
    return { status: res.status, ok: res.ok, data };
  } finally { clearTimeout(timer); }
}

// 全量 SSE 读取并原样记录事件（不提前中断）
async function postSseFull(url, body, timeoutMs = 180000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  const events = [];
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    if (!res.ok || !res.body) {
      return { status: res.status, events, error: `HTTP ${res.status}` };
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
            try { events.push(JSON.parse(line.slice(6))); } catch { /* 忽略 */ }
          }
        }
      }
    }
    return { status: res.status, events };
  } catch (e) {
    return { status: null, events, error: e.name === 'AbortError' ? 'TIMEOUT' : String(e) };
  } finally { clearTimeout(timer); }
}

async function main() {
  console.log('=== 诊断: executeCommand 审批判定与执行 ===');

  // 1. 确认当前策略（executeCommand 应不在始终允许列表）
  const policy = await post(`${BASE}/ai/approval-policy/manage`, { action: 'list' }, 15000);
  console.log('当前始终允许列表:', JSON.stringify(policy.data?.tools));
  const approved = policy.data?.tools?.includes('executeCommand') ?? false;
  console.log('executeCommand 是否在始终允许列表:', approved);

  // 2. 创建会话
  const create = await post(`${BASE}/ai/sessions/create`, { featureType: 'app', title: '诊断-审批' }, 15000);
  const convId = create.data?.data?.session?.id ?? create.data?.data?.id;
  console.log('会话 id:', convId);

  // 3. 发起真实落盘任务
  const tmpDir = `tmp_diag_${Date.now()}`;
  const fullTmp = path.join(__dirname, tmpDir);
  const taskMsg = [
    `请使用 executeCommand 工具真实创建文件 ${fullTmp}\\diag_test.txt，内容为 "diag-ok"，`,
    '然后使用 executeCommand 读取该文件内容并报告。必须真实执行命令，不能只给文字说明。',
  ].join('');

  console.log('任务:', taskMsg);
  console.log('--- 发起请求（完整记录 SSE 事件）---');
  const sse = await postSseFull(`${BASE}/app/ai/chat`, {
    message: taskMsg,
    conversationId: convId,
    modelId: MODEL_DEFAULT,
    stream: true,
  }, 180000);

  console.log('SSE 状态:', sse.status, '错误:', sse.error ?? '无');
  console.log('SSE 事件数:', sse.events.length);

  // 4. 完整打印所有事件（重点 tool-call / tool-result / tool-approval-request / done / error）
  for (const e of sse.events) {
    const keys = Object.keys(e).sort();
    console.log(`\n[${e.type}] keys=${keys.join(',')}`);
    console.log('  完整内容:', JSON.stringify(e).slice(0, 1500));
  }

  // 5. 检查文件是否真实创建
  const diagFile = path.join(fullTmp, 'diag_test.txt');
  const exists = fs.existsSync(diagFile);
  console.log('\n文件是否创建:', exists);
  if (exists) {
    console.log('文件内容:', fs.readFileSync(diagFile, 'utf-8'));
  }

  // 6. 清理
  try { fs.rmSync(fullTmp, { recursive: true, force: true }); } catch { /* 忽略 */ }
  const clear = await post(`${BASE}/ai/sessions/clear`, { featureType: 'app', conversationId: convId }, 15000);
  console.log('清理会话:', clear.status);
  process.exit(0);
}

main().catch((e) => { console.error('异常:', e); process.exit(2); });
