// info E2E Harness 三合一 HTTP 服务：测试页面 + 副作用登记 + OpenAI 兼容 Mock LLM
import * as http from 'http';
import * as net from 'net';

// info 副作用事件（fixture 页面上报的操作结果）
export interface StateEvent {
  type: string;
  value: unknown;
  ts: number;
}

// info Mock 步骤：返回一组工具调用或结束回话
export type MockStep =
  | { kind: 'tools'; calls: Array<{ name: string; args?: Record<string, unknown> }> }
  | { kind: 'final'; content: string };

// info 每用例状态：脚本 + 游标
interface CaseMockState {
  steps: MockStep[];
  cursor: number;
}

// info 事件累积（按时间序）
const stateEvents: StateEvent[] = [];

// info 用例 Mock 脚本注册表（key = CASE_ID）
const mockScripts = new Map<string, CaseMockState>();

// info 最近一次收到的 chat/completions 请求原文（诊断用）
let lastLlmRequest: unknown = null;

// info 最近一次携带工具的请求（主轮次；自动命名等旁路调用不覆盖，供系统提示断言）
let lastToolLlmRequest: unknown = null;

// info 实际监听端口
let boundPort = 0;

// info 记录副作用事件
function recordEvent(type: string, value: unknown): void {
  stateEvents.push({ type, value, ts: Date.now() });
}

// info HTML 公共响应头
function sendHtml(res: http.ServerResponse, html: string): void {
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(html);
}

// info JSON 响应
function sendJson(res: http.ServerResponse, status: number, data: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

// info 读取请求体为字符串
function readBody(req: http.IncomingMessage): Promise<string> {
  return new Promise((resolve) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
    });
    req.on('end', () => resolve(raw));
  });
}

// info 表单测试页：输入提交上报副作用并改标题
const FORM_PAGE = `<!DOCTYPE html>
<html><head><title>E2E-FORM</title></head>
<body data-e2e="form-page">
<form id="f">
  <input id="q" name="q" placeholder="search" />
  <button id="go" type="submit">GO</button>
</form>
<pre id="echo"></pre>
<script>
document.getElementById('f').addEventListener('submit', function(e){
  e.preventDefault();
  var q = document.getElementById('q').value;
  fetch('/record',{method:'POST',headers:{'content-type':'application/json'},
    body:JSON.stringify({type:'form-submit',value:q})});
  document.title='SUBMITTED:'+q;
  document.body.setAttribute('data-submitted',q);
  document.getElementById('echo').textContent='DONE:'+q;
});
</script>
</body></html>`;

// info 对话框测试页：confirm 接受/拒绝回显（Electron 渲染器不支持 window.prompt，改用 confirm 验证链路）
const DIALOG_PAGE = `<!DOCTYPE html>
<html><head><title>E2E-DIALOG</title></head>
<body data-e2e="dialog-page">
<button id="btn-confirm" onclick="var r=confirm('sure?');document.getElementById('echo').textContent='CONFIRM-ECHO:'+(r?'ACCEPTED':'DISMISSED');">confirm</button>
<button id="btn-alert" onclick="alert('hello');document.getElementById('echo').textContent='ALERT-ECHO:DONE';">alert</button>
<div id="echo"></div>
</body></html>`;

// info 悬停菜单测试页
const HOVER_PAGE = `<!DOCTYPE html>
<html><head><title>E2E-HOVER</title>
<style>#menu{display:none}.wrap:hover #menu{display:block}</style></head>
<body data-e2e="hover-page">
<div class="wrap"><div id="trigger">HOVER-ME</div><ul id="menu"><li>MENU-VISIBLE</li></ul></div>
<script>
document.getElementById('trigger').addEventListener('mouseenter',function(){
  fetch('/record',{method:'POST',headers:{'content-type':'application/json'},
    body:JSON.stringify({type:'mouseenter',value:'trigger'})});
});
</script>
</body></html>`;

// info 拖拽排序测试页（HTML5 dnd）
const DRAG_PAGE = `<!DOCTYPE html>
<html><head><title>E2E-DRAG</title>
<style>.drag-item{padding:8px;border:1px solid #999;margin:4px;width:120px;list-style:none}</style></head>
<body data-e2e="drag-page">
<ul id="list">
  <li draggable="true" id="item-a" class="drag-item">A</li>
  <li draggable="true" id="item-b" class="drag-item">B</li>
  <li draggable="true" id="item-c" class="drag-item">C</li>
</ul>
<script>
(function(){
  var list=document.getElementById('list');
  var dragged=null;
  list.addEventListener('dragstart',function(e){dragged=e.target.closest('.drag-item');e.dataTransfer.effectAllowed='move';});
  list.addEventListener('dragover',function(e){e.preventDefault();e.dataTransfer.dropEffect='move';});
  list.addEventListener('drop',function(e){
    e.preventDefault();
    if(!dragged)return;
    var target=e.target.closest('.drag-item');
    if(target&&target!==dragged){list.insertBefore(dragged,target);}
    dragged=null;
    setTimeout(function(){
      fetch('/record',{method:'POST',headers:{'content-type':'application/json'},
        body:JSON.stringify({type:'dnd-order',
          value:Array.prototype.map.call(document.querySelectorAll('.drag-item'),function(li){return li.id;})})});
    },50);
  });
})();
</script>
</body></html>`;

// info console 噪声测试页（供 read 工具 consoleErrors 断言）
const NOISE_PAGE = `<!DOCTYPE html>
<html><head><title>E2E-NOISE</title></head>
<body data-e2e="noise-page">
<main><h1>NOISE-TITLE</h1></main>
<script>
console.error('E2E_CONSOLE_ERROR_1');
console.warn('E2E_CONSOLE_WARN_1');
setTimeout(function(){throw new Error('E2E_PAGE_ERROR_1');},100);
</script>
</body></html>`;

// info 慢任务页（deferredResultId 续等）
const SLOW_PAGE = `<!DOCTYPE html>
<html><head><title>E2E-SLOW</title></head>
<body data-e2e="slow-page">
<button id="slow">START</button><output id="out"></output>
<script>
document.getElementById('slow').onclick=async function(){
  document.getElementById('out').value='RUNNING';
  await new Promise(function(r){setTimeout(r,3000);});
  document.getElementById('out').value='DONE-42';
  fetch('/record',{method:'POST',headers:{'content-type':'application/json'},
    body:JSON.stringify({type:'slow-done',value:'DONE-42'})});
};
</script>
</body></html>`;

// info 首页（homeUrl 初始落地页，无副作用）
const INDEX_PAGE = `<!DOCTYPE html>
<html><head><title>E2E-INDEX</title></head>
<body data-e2e="index-page"><h1>E2E-HARNESS-READY</h1></body></html>`;

// info 从请求中解析用户消息文本（兼容 messages 数组多种 role 结构）
function extractUserText(body: Record<string, unknown>): string {
  const messages = body.messages as Array<{ role?: string; content?: unknown }> | undefined;
  if (!Array.isArray(messages)) return '';
  const lastUser = [...messages].reverse().find((m) => m.role === 'user');
  if (!lastUser) return '';
  if (typeof lastUser.content === 'string') return lastUser.content;
  // info AI SDK 多段 content：取 text 片段拼接
  if (Array.isArray(lastUser.content)) {
    return (lastUser.content as Array<{ type?: string; text?: string }>)
      .filter((p) => p.type === 'text' && p.text)
      .map((p) => p.text as string)
      .join('\n');
  }
  return '';
}

// info 从请求中提取 system 文本（messages 数组的 role=system 或顶层 system 字段）
function extractSystemText(body: Record<string, unknown>): string {
  const messages = body.messages as Array<{ role?: string; content?: unknown }> | undefined;
  if (Array.isArray(messages)) {
    const sys = messages.find((m) => m.role === 'system');
    if (sys) {
      if (typeof sys.content === 'string') return sys.content;
      if (Array.isArray(sys.content)) {
        return (sys.content as Array<{ type?: string; text?: string }>)
          .filter((p) => p.type === 'text' && p.text)
          .map((p) => p.text as string)
          .join('\n');
      }
    }
    return '';
  }
  const sys = body.system;
  if (typeof sys === 'string') return sys;
  if (Array.isArray(sys)) {
    return (sys as Array<{ type?: string; text?: string }>)
      .filter((p) => p.type === 'text' && p.text)
      .map((p) => p.text as string)
      .join('\n');
  }
  return '';
}

// info 请求轮次计数（IDE 团队默认脚本：按调用序推进 拆解→专家→汇总）
let ideTeamRound = 0;

// info IDE 单 agent 写文件脚本标记（首轮 write_file 工具调用，末轮 final）
let ideWriteFileCalled = false;

/**
 * IDE 团队默认脚本（无 E2E 标记时命中）：
 * system 含「Team Lead + 拆解」→ 返回 JSON 计划；含「专家」→ 任务完成文本；
 * 含「汇总」→ 最终交付说明；其余工具轮 → 通用完成文本
 */
function buildIdeTeamDefaultStep(body: Record<string, unknown>): MockStep {
  const systemText = extractSystemText(body);
  const userText = extractUserText(body);
  const allText = `${systemText}\n${userText}`;
  console.log(`[mock-llm] IDE-TEAM allText=${allText.slice(0, 120).replace(/\n/g, ' | ')}`);
  // info IDE 子任务双派发脚本：用户消息含「创建两个子任务」→ 首轮并发两个 TaskCreate，末轮 final 收口
  // info 请求轮次以 tools 数组是否已含 task-create 工具调用结果区分（首轮无 / 续轮有）
  if (allText.includes('智能助手') && userText.includes('创建两个子任务')) {
    const historyText = JSON.stringify(body.messages ?? []).slice(0, 200000);
    const alreadyDispatched = historyText.includes('task-dispatch-round-one');
    if (!alreadyDispatched) {
      return {
        kind: 'tools',
        calls: [
          {
            name: 'TaskCreate',
            args: { prompt: 'task-dispatch-round-one: reply with the single word ALPHA' },
          },
          {
            name: 'TaskCreate',
            args: { prompt: 'task-dispatch-round-two: reply with the single word BETA' },
          },
        ],
      };
    }
    return { kind: 'final', content: 'Two background subtasks dispatched (mock).' };
  }
  // info IDE 单 agent 写文件脚本：用户消息含「写文件」→ 首轮返回 write_file 工具调用，末轮 final 收口
  if (allText.includes('智能助手') && userText.includes('写文件')) {
    if (!ideWriteFileCalled) {
      ideWriteFileCalled = true;
      return {
        kind: 'tools',
        calls: [
          {
            name: 'write_file',
            args: {
              relPath: 'm6-agent-demo/hello.html',
              content:
                '<!DOCTYPE html>\n<html>\n<head><title>Hello</title></head>\n<body>\n  <h1>Hello World</h1>\n</body>\n</html>\n',
            },
          },
        ],
      };
    }
    return { kind: 'final', content: '已创建 m6-agent-demo/hello.html（mock 脚本），等待用户在审阅卡确认。' };
  }
  if (allText.includes('Team Lead') && allText.includes('JSON')) {
    ideTeamRound += 1;
    return {
      kind: 'final',
      content:
        '{"summary":"团队执行计划已生成（mock）","tasks":[' +
        '{"expertId":"fe-1","expertName":"前端专家","roleType":"frontend",' +
        '"task":"实现 hello world HTML 页面","dependencies":[],"acceptanceCriteria":["包含 h1 标题"]}' +
        ']}',
    };
  }
  if (allText.includes('【团队任务】')) {
    return { kind: 'final', content: '任务已完成（mock）：页面已按验收标准实现。' };
  }
  if (allText.includes('请评审团队交付')) {
    return { kind: 'final', content: 'verdict: approved\n评审通过（mock）。' };
  }
  if (allText.includes('请评估需求清晰度')) {
    return { kind: 'final', content: 'verdict: ok\n预检通过（mock）。' };
  }
  if (allText.includes('请汇总团队工作成果')) {
    return { kind: 'final', content: '团队交付完成（mock）：hello world 页面已由前端专家实现。' };
  }
  if (allText.includes('修订后的 JSON 计划')) {
    return {
      kind: 'final',
      content:
        '{"summary":"修订计划（mock）","tasks":[' +
        '{"expertId":"fe-1","expertName":"前端专家","roleType":"frontend",' +
        '"task":"实现 hello world HTML 页面","dependencies":[]}' +
        ']}',
    };
  }
  return { kind: 'final', content: `[IDE-TEAM-MOCK] 第${ideTeamRound}轮通用应答` };
}

// info 组装 OpenAI Chat Completions 响应
function buildOpenAiResponse(caseId: string, step: MockStep, idx: number): Record<string, unknown> {
  const created = Math.floor(Date.now() / 1000);
  if (step.kind === 'final') {
    return {
      id: `chatcmpl-e2e-${caseId}-${idx}`,
      object: 'chat.completion',
      created,
      model: 'e2e-mock',
      choices: [
        {
          index: 0,
          message: { role: 'assistant', content: step.content },
          finish_reason: 'stop',
        },
      ],
      usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
    };
  }
  return {
    id: `chatcmpl-e2e-${caseId}-${idx}`,
    object: 'chat.completion',
    created,
    model: 'e2e-mock',
    choices: [
      {
        index: 0,
        message: {
          role: 'assistant',
          content: null,
          tool_calls: step.calls.map((c, i) => ({
            id: `call_${caseId}_${idx}_${i}`,
            type: 'function',
            function: { name: c.name, arguments: JSON.stringify(c.args ?? {}) },
          })),
        },
        finish_reason: 'tool_calls',
      },
    ],
    usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
  };
}

// info Mock LLM /models 模型发现（OpenAI 兼容 GET 端点；name 对齐宿主解析字段）
function handleListModels(res: http.ServerResponse): void {
  sendJson(res, 200, {
    object: 'list',
    data: [
      { id: 'e2e-mock', name: 'E2E Mock Model', owned_by: 'e2e' },
      { id: 'e2e-mock-mini', name: 'E2E Mock Mini', owned_by: 'e2e' },
    ],
  });
}

// info 处理 Mock LLM 请求（任意以 chat/completions 结尾的 POST 路径）
async function handleChatCompletions(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
  const raw = await readBody(req);
  try {
    const body = JSON.parse(raw || '{}') as Record<string, unknown>;
    lastLlmRequest = body;
    if (Array.isArray(body.tools) && body.tools.length > 0) {
      lastToolLlmRequest = body;
    }

    // info 流式请求统一以非流式 SSE 单帧应答（AI SDK 兼容 stream:true 场景）
    const wantsStream = body.stream === true;
    const userText = extractUserText(body);
    const match = /\[E2E:(C\d+|R\d+)\]/.exec(userText);

    const caseId = match ? match[1] : 'IDE-TEAM';
    const mock = mockScripts.get(caseId);
    // info 仅带 tools 的请求（agent 自循环轮次）消费脚本；
    // info 自动命名/摘要等旁路 generateText 调用无 tools 字段，直接回固定应答，防止偷步
    const hasTools = Array.isArray(body.tools) && body.tools.length > 0;
    if (!match) {
      if (hasTools) {
        // info IDE 团队场景默认脚本：请求不含 E2E 标记但携带工具（编排器 generateText/streamText 轮次）
        console.log(`[mock-llm] IDE-TEAM 默认脚本 流式=${wantsStream} systemTail=${extractSystemText(body).slice(-400).replace(/\n/g, ' | ')}`);
        respondCompletion(res, wantsStream, buildOpenAiResponse('IDE-TEAM', buildIdeTeamDefaultStep(body), 0));
        return;
      }
      // info 无标记且无工具（旁路 generateText：自动命名/摘要）→ 固定应答
      console.log(`[mock-llm] NO-MARKER system=${extractSystemText(body).slice(-500).replace(/\n/g, ' | ')}`);
      respondCompletion(res, wantsStream, buildOpenAiResponse(
        'UNKNOWN',
        { kind: 'final', content: '[E2E:NO-MARKER]' },
        0,
      ));
      return;
    }
    if (!mock || !hasTools) {
      console.log(`[mock-llm] ${caseId} 流式=${wantsStream} 非工具轮次（tools=${hasTools}）跳过脚本`);
      respondCompletion(res, wantsStream, buildOpenAiResponse(
        caseId,
        { kind: 'final', content: '[E2E:NO-TOOLS-ROUND]' },
        -1,
      ));
      return;
    }
    if (mock.cursor >= mock.steps.length) {
      console.log(`[mock-llm] ${caseId} 流式=${wantsStream} 脚本已耗尽`);
      respondCompletion(res, wantsStream, buildOpenAiResponse(
        caseId,
        { kind: 'final', content: '[E2E:SCRIPT-EXHAUSTED]' },
        mock.cursor,
      ));
      return;
    }

    const step = mock.steps[mock.cursor];
    mock.cursor += 1;
    // info 单行观测日志：定位"模型是否收到脚本步骤/收到哪一步"
    const brief = step.kind === 'tools'
      ? `tools(${step.calls.map((c) => c.name).join(',')})`
      : `final(${step.content.slice(0, 40)})`;
    console.log(`[mock-llm] ${caseId} 流式=${wantsStream} 第${mock.cursor}步 ${brief}`);
    respondCompletion(res, wantsStream, buildOpenAiResponse(caseId, step, mock.cursor));
  } catch {
    sendJson(res, 400, { error: { message: 'bad request' } });
  }
}

// info 非流式直出或流式单帧输出
function respondCompletion(res: http.ServerResponse, stream: boolean, payload: Record<string, unknown>): void {
  if (!stream) {
    sendJson(res, 200, payload);
    return;
  }
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
  });
  // info AI SDK openai-completions 流式帧：首帧 role，末帧含 finish_reason，最后一行 [DONE]
  const id = String(payload.id ?? 'chatcmpl-e2e');
  const created = Number(payload.created ?? Math.floor(Date.now() / 1000));
  const model = String(payload.model ?? 'e2e-mock');
  const choice0 = (payload.choices as Array<Record<string, unknown>> | undefined)?.[0] ?? {};
  const message = choice0.message as Record<string, unknown> | undefined;
  const toolCalls = message?.tool_calls as Array<Record<string, unknown>> | undefined;
  const content = message?.content as string | null;
  const frames: Array<Record<string, unknown>> = [];

  if (Array.isArray(toolCalls) && toolCalls.length > 0) {
    // info 流式工具帧须携带 OpenAI 规范要求的 index（SDK 按 index 聚合增量，缺失会导致调用被丢弃）
    // info 单帧整块下发：首帧带完整 tool_calls，次帧空 delta 收口 finish_reason
    frames.push({
      id, object: 'chat.completion.chunk', created, model,
      choices: [{
        index: 0,
        delta: {
          role: 'assistant',
          content: null,
          tool_calls: toolCalls.map((tc, i) => ({ index: i, ...tc })),
        },
        finish_reason: null,
      }],
    });
    frames.push({
      id, object: 'chat.completion.chunk', created, model,
      choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }],
    });
  } else {
    frames.push({
      id, object: 'chat.completion.chunk', created, model,
      choices: [{ index: 0, delta: { role: 'assistant', content: content ?? '' }, finish_reason: null }],
    });
    frames.push({
      id, object: 'chat.completion.chunk', created, model,
      choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
    });
  }

  for (const frame of frames) {
    res.write(`data: ${JSON.stringify(frame)}\n\n`);
  }
  res.write('data: [DONE]\n\n');
  res.end();
}

// info 注册用例 Mock 脚本
export function registerCaseScript(caseId: string, steps: MockStep[]): void {
  mockScripts.set(caseId, { steps: JSON.parse(JSON.stringify(steps)), cursor: 0 });
}

// info 获取指定用例游标（报告用）
export function getMockCursor(caseId: string): number {
  return mockScripts.get(caseId)?.cursor ?? -1;
}

// info 重置全部事件与游标
export function resetMockAndState(): void {
  stateEvents.length = 0;
  mockScripts.forEach((mock) => {
    mock.cursor = 0;
  });
}

// info 最近一次 LLM 请求快照（失败诊断）
export function getLastLlmRequest(): unknown {
  return lastLlmRequest;
}

// info 等待某类型最新副作用事件（轮询 /state 同源内存读取）
export async function waitForEvent(type: string, timeoutMs = 15000): Promise<StateEvent> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const found = [...stateEvents].reverse().find((e) => e.type === type);
    if (found) return found;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`等待副作用事件超时: ${type}`);
}

// info fixture 服务基础地址
export function fixtureBaseUrl(): string {
  return `http://127.0.0.1:${boundPort}`;
}

// info 启动三合一服务（从首选端口起试绑）
export function startFixtureServer(preferredPort = 14100): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      void route(req, res).catch(() => sendJson(res, 500, { error: 'harness error' }));
    });

    server.on('error', (err: NodeJS.ErrnoException) => {
      if (err.code === 'EADDRINUSE') {
        tryNext(server, preferredPort + 1, resolve, reject);
      } else {
        reject(err);
      }
    });

    server.listen(preferredPort, '127.0.0.1', () => {
      boundPort = preferredPort;
      // fixture 仅服务测试期间请求，不阻止测试进程退出
      server.unref();
      resolve(boundPort);
    });
  });
}

// info 端口被占时递增重试
function tryNext(server: net.Server, nextPort: number, done: (port: number) => void, reject: (e: Error) => void): void {
  if (nextPort > 14120) {
    reject(new Error('fixture 端口耗尽'));
    return;
  }
    server.listen(nextPort, '127.0.0.1', () => {
      boundPort = nextPort;
      server.unref();
      // info 端口成功后备注实际监听端口
      done(boundPort);
    });
}

// info 路由分发
async function route(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
  const url = req.url ?? '/';
  const pathOnly = url.split('?')[0];

  if (req.method === 'POST' && pathOnly === '/record') {
    const raw = await readBody(req);
    try {
      const parsed = JSON.parse(raw || '{}') as { type?: string; value?: unknown };
      recordEvent(parsed.type ?? 'unknown', parsed.value ?? null);
      sendJson(res, 200, { ok: true });
    } catch {
      sendJson(res, 400, { ok: false });
    }
    return;
  }

  if (req.method === 'GET' && pathOnly === '/state') {
    sendJson(res, 200, { events: stateEvents });
    return;
  }

  if (req.method === 'POST' && pathOnly === '/mock/reset') {
    resetMockAndState();
    sendJson(res, 200, { ok: true });
    return;
  }

  // info Mock LLM 诊断：最近一次带工具请求的 system 文本（规则注入等系统提示断言用）
  if (req.method === 'GET' && pathOnly === '/mock/last-system') {
    const source = (lastToolLlmRequest ?? lastLlmRequest) as Record<string, unknown> | null;
    sendJson(res, 200, {
      system: source ? extractSystemText(source) : '',
    });
    return;
  }

  // info Mock LLM：兼容 baseUrl 带/不带 /v1 的两种拼接方式
  if (
    req.method === 'POST' &&
    (pathOnly.endsWith('/chat/completions') || pathOnly.endsWith('/responses'))
  ) {
    await handleChatCompletions(req, res);
    return;
  }

  // info Mock LLM：OpenAI 兼容模型发现端点
  if (req.method === 'GET' && pathOnly.endsWith('/models')) {
    handleListModels(res);
    return;
  }

  switch (pathOnly) {
    case '/form':
      sendHtml(res, FORM_PAGE);
      return;
    case '/dialog':
      sendHtml(res, DIALOG_PAGE);
      return;
    case '/hover-menu':
      sendHtml(res, HOVER_PAGE);
      return;
    case '/drag':
      sendHtml(res, DRAG_PAGE);
      return;
    case '/console-noise':
      sendHtml(res, NOISE_PAGE);
      return;
    case '/slow-task':
      sendHtml(res, SLOW_PAGE);
      return;
    default:
      sendHtml(res, INDEX_PAGE);
  }
}
