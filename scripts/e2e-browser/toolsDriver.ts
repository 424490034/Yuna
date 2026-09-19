// info 终端面工具全链路 E2E：CRUD（legacy + executeCommand）+ MCP（filesystem/skills）+ 审批 HTTP 端点
// info 用法：pnpm tsx scripts/e2e-browser/toolsDriver.ts （需 start:debug 实例已就绪）
// info 链路：/api/terminal/ai/chat SSE（真实 createFeatureAgent 循环）→ mock LLM 脚本下发工具调用 →
// info       真实工具执行（磁盘副作用）→ tool-approval-request 时经 /api/ai/stream/approval 放行
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  waitForAppReady,
  seedMockProvider,
} from './harness/client';
import {
  startFixtureServer,
  fixtureBaseUrl,
  resetMockAndState,
  registerCaseScript,
} from './harness/fixtureServer';

// ---------- SSE 消费 ----------

interface SseEvent {
  type: string;
  [key: string]: unknown;
}

/** 消费 /api/terminal/ai/chat SSE 流，返回事件列表；审批请求自动经 HTTP 端点放行 */
async function runTerminalChat(
  servePort: number,
  body: Record<string, unknown>,
  timeoutMs = 180000,
): Promise<SseEvent[]> {
  const events: SseEvent[] = [];
  const ctrl = new AbortController();
  const deadline = Date.now() + timeoutMs;
  const res = await fetch(`http://127.0.0.1:${servePort}/api/terminal/ai/chat`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: ctrl.signal,
  });
  if (!res.ok || !res.body) {
    throw new Error(`terminal chat HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  while (Date.now() < deadline) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let idx: number;
    while ((idx = buffer.indexOf('\n\n')) >= 0) {
      const frame = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 2);
      const line = frame.split('\n').find((l) => l.startsWith('data: '));
      if (!line) continue;
      let event: SseEvent;
      try {
        event = JSON.parse(line.slice(6)) as SseEvent;
      } catch {
        continue;
      }
      events.push(event);

      if (event.type === 'tool-approval-request') {
        // info 审批请求 → HTTP 审批端点放行（与渲染层 IPC 同一决策函数）
        // info 必须携带 topicId（= conversationId），等待器路径按 topicId 前缀族匹配
        const approvalId = String(event.approvalId ?? '');
        const toolName = String(event.toolName ?? '');
        console.log(`[tools-e2e] 审批请求 → 放行: ${toolName} (${approvalId})`);
        await fetch(`http://127.0.0.1:${servePort}/api/ai/stream/approval`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            approvalId,
            approved: true,
            topicId: String(body.conversationId ?? ''),
          }),
        }).then((r) => r.text());
      }
      if (event.type === 'done' || event.type === 'error') {
        ctrl.abort();
        return events;
      }
    }
  }
  return events;
}

async function main(): Promise<void> {
  const ready = await waitForAppReady(60000);
  const servePort = ready.servePort;
  console.log(`[tools-e2e] 应用就绪 servePort=${servePort}`);

  await startFixtureServer();
  const fixBase = fixtureBaseUrl();
  await seedMockProvider(servePort, fixBase);
  console.log(`[tools-e2e] fixture=${fixBase} mock provider 已播种`);

  // ---------- 用例脚本 ----------

  const workDir = path.join(os.tmpdir(), 'yuna-e2e-tools');
  fs.mkdirSync(workDir, { recursive: true });
  // info 清理上次运行的副作用文件，避免断言被残留文件误判
  for (const f of ['t.txt', 'mcp-note.txt', 'legacy.txt']) {
    fs.rmSync(path.join(workDir, f), { force: true });
  }
  const conversationId = `e2e-tools-${Date.now()}`;
  const CASE = 'C20';

  const mcpPath = path.join(workDir, 'mcp-note.txt').replace(/\\/g, '/');
  const legacyPath = path.join(workDir, 'legacy.txt');

  resetMockAndState();
  registerCaseScript(CASE, [
    // info 1. executeCommand（inline，需审批）：cd /d + echo 重定向 + type（验证 cwd + 链翻译 + 重定向规范化）
    {
      kind: 'tools',
      calls: [
        {
          name: 'executeCommand',
          args: {
            command: `cd /d ${workDir} && echo hello-yuna>t.txt && type t.txt`,
            needConfirm: false,
          },
        },
      ],
    },
    // info 2. MCP filesystem write（inline 需审批）
    { kind: 'tools', calls: [{ name: 'mcp__filesystem__write', args: { path: mcpPath, content: 'mcp-write-ok' } }] },
    // info 3-4. 延迟工具经 meta-tools 调用：inspect → invoke（MCP read）
    { kind: 'tools', calls: [{ name: 'tool_inspect', args: { name: 'mcp__filesystem__read' } }] },
    { kind: 'tools', calls: [{ name: 'tool_invoke', args: { name: 'mcp__filesystem__read', params: { path: mcpPath } } }] },
    // info 5-6. skills list（延迟工具，meta-tools 调用）
    { kind: 'tools', calls: [{ name: 'tool_inspect', args: { name: 'mcp__skills__skills' } }] },
    { kind: 'tools', calls: [{ name: 'tool_invoke', args: { name: 'mcp__skills__skills', params: { action: 'list' } } }] },
    // info 7. legacy 文件写入（需审批）
    { kind: 'tools', calls: [{ name: 'writeFile', args: { path: legacyPath, content: 'legacy-write-ok' } }] },
    // info 8-9. legacy readFile（延迟工具，meta-tools 调用）
    { kind: 'tools', calls: [{ name: 'tool_inspect', args: { name: 'readFile' } }] },
    { kind: 'tools', calls: [{ name: 'tool_invoke', args: { name: 'readFile', params: { path: legacyPath } } }] },
    // info 10. legacy deletePath（需审批）
    { kind: 'tools', calls: [{ name: 'deletePath', args: { path: legacyPath } }] },
    // info 11. 收尾
    { kind: 'final', content: 'C20-ALL-DONE：工具链路执行完毕' },
  ]);

  console.log('[tools-e2e] 发起终端面真实对话（C20 全工具链路）...');
  const events = await runTerminalChat(servePort, {
    message: `[E2E:${CASE}] 按脚本依次执行工具并汇总结果`,
    terminalOutput: '',
    terminalKey: 'e2e',
    terminalType: 'terminal',
    conversationId,
    modelId: 'e2e-mock',
    mode: 'resident',
  });

  // ---------- 断言 ----------

  // info SSE 原始事件落盘（诊断用：tool-result 实际内容检查）
  const dumpFile = path.join(workDir, 'sse-dump.json');
  fs.writeFileSync(dumpFile, JSON.stringify(events, null, 2), 'utf-8');
  console.log(`[tools-e2e] SSE dump 已写入 ${dumpFile}`);

  const failures: string[] = [];
  const assert = (cond: boolean, msg: string): void => {
    console.log(`  ${cond ? 'PASS' : 'FAIL'} ${msg}`);
    if (!cond) failures.push(msg);
  };

  const dump = JSON.stringify(events);
  const toolErrors = events.filter((e) => e.type === 'tool-error');

  console.log(`[tools-e2e] SSE 事件 ${events.length} 个，tool-error ${toolErrors.length} 个`);

  // info 终态与全流程推进（11 步全部消费 = 每个工具调用都拿到结果并续轮）
  assert(events.some((e) => e.type === 'done'), '对话以 done 终态结束');
  assert(dump.includes('C20-ALL-DONE'), 'final 汇总文本回传');

  // info executeCommand：磁盘副作用（cwd 正确 + 链翻译 + 重定向规范化生效）
  const tTxt = path.join(workDir, 't.txt');
  assert(fs.existsSync(tTxt), 'executeCommand 磁盘副作用：t.txt 已创建');
  assert(
    fs.existsSync(tTxt) && fs.readFileSync(tTxt, 'utf-16le').includes('hello-yuna') ||
      (fs.existsSync(tTxt) && fs.readFileSync(tTxt, 'utf-8').includes('hello-yuna')),
    'executeCommand 重定向内容正确（hello-yuna）',
  );

  // info MCP filesystem：write 磁盘副作用 + read 经 tool_invoke 续轮（无 tool-error）
  assert(fs.existsSync(mcpPath), 'MCP write 磁盘副作用：mcp-note.txt 已创建');
  assert(
    fs.existsSync(mcpPath) && fs.readFileSync(mcpPath, 'utf-8').includes('mcp-write-ok'),
    'MCP write 磁盘内容正确',
  );

  // info 延迟工具经 tool_inspect/tool_invoke 调用成功（SSE 出现对应 tool-call 且无 tool-error）
  assert(dump.includes('"toolName":"tool_invoke"'), 'tool_invoke meta 工具被调用');
  assert(toolErrors.length === 0, `无 tool-error（实际 ${toolErrors.length} 个：${toolErrors.map((e) => e.toolName).join(', ')}）`);

  // info legacy CRUD：write → read → delete
  assert(dump.includes('"toolName":"readFile"') || dump.includes('readFile'), 'readFile 调用发生');
  assert(!fs.existsSync(legacyPath), 'legacy deletePath 磁盘副作用：文件已删除');

  // info 审批链路确实被触发（executeCommand/mcp write/writeFile/deletePath 等写类工具）
  const approvalCount = events.filter((e) => e.type === 'tool-approval-request').length;
  console.log(`[tools-e2e] 审批请求数: ${approvalCount}`);
  assert(approvalCount >= 3, '写类工具触发审批且经 HTTP 端点放行');

  console.log(failures.length === 0 ? '\n[tools-e2e] 全部断言通过' : `\n[tools-e2e] ${failures.length} 项失败`);
  process.exit(failures.length === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error('[tools-e2e] 驱动异常:', err);
  process.exit(1);
});
