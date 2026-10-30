// info L1 全量工具用例：C00~C14（确定性 Mock 脚本 + 硬副作用断言）
import {
  registerCaseScript,
  waitForEvent,
  getMockCursor,
  getLastLlmRequest,
} from '../harness/fixtureServer';
import {
  chatStream,
  getSessionDetail,
  updateSettings,
  clearSession,
  inspectTopic,
} from '../harness/client';
import type { AppDriver } from '../harness/driver';

// info 用例执行上下文
export interface CaseCtx {
  servePort: number;
  driver: AppDriver;
  conversationId: string;
  // info Edge 窗口真实标签页 id（chat/stream 的视图路由键，缺省时主进程回退 conversationId 导致视图无法定位）
  tabId?: string;
  // info UI 模式发送命中的 yuna 线程 id（用于读取 yuna 线程消息）
  yunaThreadId?: string;
  fixBase: string;
  permissionMode: string;
  approveMode: 'auto' | 'plan-b';
  artifactsDir: string;
}

// info 断言收集器
export class Assert {
  failures: string[] = [];

  // info 断言为真
  that(cond: boolean, message: string): void {
    if (!cond) this.failures.push(message);
  }

  // info 正则断言（对会话 JSON 全文）
  match(text: string, re: RegExp, message: string): void {
    if (!re.test(text)) this.failures.push(`${message}（未匹配 ${re}）`);
  }
}

// info 用例执行结果
export interface CaseResult {
  id: string;
  name: string;
  status: 'PASS' | 'FAIL' | 'SKIP' | 'WARN';
  durationMs: number;
  failures: string[];
  evidence: string;
  cursor: number;
}

// info 拉取会话消息 JSON 全文（嵌套树解包：content 与 parts 一并序列化作为断言证据）
async function loadDump(ctx: CaseCtx): Promise<string> {
  const detail = await getSessionDetail(ctx.servePort, ctx.conversationId);
  return JSON.stringify(detail.messages?.messages?.map((m) => m.message) ?? []);
}

// info 从文本中提取截图 data URI 并落盘，返回文件路径或 null
async function extractScreenshot(dump: string, artifactsDir: string, filename: string): Promise<string | null> {
  // info 长度阈值 2000：fixture 页面简单，PNG 压缩后 base64 可能远小于常见网页截图
  const m = /data:image\/(png|jpeg);base64,([A-Za-z0-9+/=]{2000,})/.exec(dump);
  if (!m) return null;
  const fs = await import('fs');
  const path = await import('path');
  const buf = Buffer.from(m[2], 'base64');
  // info 校验图片魔数：PNG 89504E47 / JPEG FFD8FF
  const isPng = buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  const isJpeg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  if (!isPng && !isJpeg) return null;
  const out = path.join(artifactsDir, `${filename}.${isPng ? 'png' : 'jpg'}`);
  fs.writeFileSync(out, buf);
  return out;
}

// info 执行一轮 Mock 对话并等待 final 标记出现在会话中，返回最终 dump；期间 Plan-B 审批放行
async function executeCase(ctx: CaseCtx, caseId: string, steps: Parameters<typeof registerCaseScript>[1]): Promise<string> {
  registerCaseScript(caseId, steps);

  // info 每用例重读活跃 tabId：UI 重置后原视图可能已被重建为新键，避免陈旧 tabId 打空导致连环失败
  const freshTabId = await ctx.driver.getActiveTabId();
  const tabId = freshTabId ?? ctx.tabId;
  ctx.tabId = tabId;

  const { topicId } = await chatStream(ctx.servePort, {
    message: `[E2E:${caseId}] 按脚本执行浏览器操作`,
    conversationId: ctx.conversationId,
    permissionMode: ctx.permissionMode,
    modelId: 'e2e-mock',
    tabId,
  });

  const lastStep = steps[steps.length - 1];
  const marker = lastStep.kind === 'final' ? lastStep.content : '';
  const deadline = Date.now() + 120000;

  while (Date.now() < deadline) {
    if (ctx.approveMode === 'plan-b') {
      const snap = await inspectTopic(ctx.servePort, topicId);
      if (snap?.executions.some((e) => e.awaitingApproval)) {
        await ctx.driver.approvePendingApproval();
      }
    }
    const dump = await loadDump(ctx);
    if (dump.includes(marker)) return dump;
    await new Promise((r) => setTimeout(r, 600));
  }
  // info 超时附带最近一次 Mock LLM 请求摘要，加速定位断流环节
  const llmReq = getLastLlmRequest() as { messages?: unknown[] } | null;
  const lastMsgCnt = Array.isArray(llmReq?.messages) ? llmReq.messages.length : -1;
  throw new Error(
    `用例 ${caseId} 超时未完成（cursor=${getMockCursor(caseId)}, 最近LLM请求消息数=${lastMsgCnt}）`,
  );
}

// info 标准用例骨架：执行对话 → 带业务断言
async function runScriptCase(
  ctx: CaseCtx,
  caseId: string,
  steps: Parameters<typeof registerCaseScript>[1],
  assertFn: (a: Assert, ctx: CaseCtx, dump: string) => Promise<void>,
): Promise<Omit<CaseResult, 'name'>> {
  const startedAt = Date.now();
  let dump = '';
  let fatal: string | null = null;
  try {
    dump = await executeCase(ctx, caseId, steps);
  } catch (err) {
    fatal = err instanceof Error ? err.message : String(err);
  }

  const a = new Assert();
  if (fatal) a.failures.push(fatal);
  try {
    await assertFn(a, ctx, dump);
  } catch (err) {
    a.failures.push(`断言过程异常: ${err instanceof Error ? err.message : String(err)}`);
  }

  return {
    id: caseId,
    status: a.failures.length === 0 ? 'PASS' : 'FAIL',
    durationMs: Date.now() - startedAt,
    failures: a.failures,
    // info 证据：会话 dump 尾部留存（相关轮次在会话末尾，报告中可直接定位缺失内容）
    evidence: dump ? dump.slice(-4000) : '',
    cursor: getMockCursor(caseId),
  };
}

// info L1 用例定义表
export interface L1Case {
  id: string;
  name: string;
  run: (ctx: CaseCtx) => Promise<Omit<CaseResult, 'name'>>;
}

const M = {
  openPage: 'page_open_page',
  navigate: 'page_navigate_page',
  read: 'page_read_page',
  click: 'page_click_element',
  type: 'page_type_in_page',
  hover: 'page_hover_element',
  drag: 'page_drag_element',
  shot: 'page_screenshot_page',
  dialog: 'page_handle_dialog',
  runCode: 'page_run_playwright_code',
} as const;

export function buildL1Cases(): L1Case[] {
  return [
    {
      id: 'C01',
      name: `${M.openPage} 打开新页返回 summary`,
      async run(ctx) {
        return runScriptCase(ctx, 'C01', [
          { kind: 'tools', calls: [{ name: M.openPage, args: { url: `${ctx.fixBase}/form` } }] },
          { kind: 'final', content: 'OPEN-DONE' },
        ], async (a, _c, dump) => {
          a.match(dump, new RegExp(M.openPage), '存在 page_open_page 调用');
          // info 默认标签页已指向 fixture /form（同 host），open_page 按设计可能返回
          // info 新页 summary 或同 host 复用建议（复用建议同样列出标题与 URL）；
          // info 「强制新建返回 summary」场景由 C03 forceNew 专门覆盖
          a.match(dump, /E2E-FORM/, '返回内容含表单页标题');
          a.match(dump, new RegExp(`[^"']*/form`), '返回内容含目标 URL');
        });
      },
    },
    {
      id: 'C02',
      name: `${M.openPage} 同 host 复用提示`,
      async run(ctx) {
        return runScriptCase(ctx, 'C02', [
          { kind: 'tools', calls: [{ name: M.openPage, args: { url: `${ctx.fixBase}/dialog` } }] },
          { kind: 'final', content: 'REUSE-CHECK-DONE' },
        ], async (a, _c, dump) => {
          a.match(dump, /建议复用|forceNew/, '返回同 host 复用建议');
        });
      },
    },
    {
      id: 'C03',
      name: `${M.openPage} forceNew 强制新建`,
      async run(ctx) {
        return runScriptCase(ctx, 'C03', [
          { kind: 'tools', calls: [{ name: M.openPage, args: { url: `${ctx.fixBase}/dialog`, forceNew: true } }] },
          { kind: 'final', content: 'FORCE-DONE' },
        ], async (a, _c, dump) => {
          const seg = dump.slice(Math.max(0, dump.indexOf('[E2E:C03]')));
          a.match(seg, /Title:\s*E2E-DIALOG/, '强制新建后正常返回新页 summary');
          // info 否定断言：forceNew 时不应再返回同 host 复用建议
          const at = seg.indexOf('tool-result');
          const tail = at >= 0 ? seg.slice(at) : seg;
          a.that(!/建议复用/.test(tail), '强制新建不应返回同 host 复用建议');
        });
      },
    },
    {
      id: 'C04',
      name: `${M.navigate} url/reload`,
      async run(ctx) {
        return runScriptCase(ctx, 'C04', [
          {
            kind: 'tools',
            calls: [
              { name: M.navigate, args: { type: 'url', url: `${ctx.fixBase}/form` } },
              { name: M.navigate, args: { type: 'reload' } },
              { name: M.read },
            ],
          },
          { kind: 'final', content: 'NAV-DONE' },
        ], async (a, _c, dump) => {
          a.match(dump, /E2E-FORM/, 'reload 后读到表单页标题');
        });
      },
    },
    {
      id: 'C05',
      name: `${M.read} 快照与 console 错误捕获`,
      async run(ctx) {
        return runScriptCase(ctx, 'C05', [
          {
            kind: 'tools',
            calls: [
              { name: M.navigate, args: { type: 'url', url: `${ctx.fixBase}/console-noise` } },
              { name: M.read },
            ],
          },
          { kind: 'final', content: 'READ-DONE' },
        ], async (a, _c, dump) => {
          a.match(dump, /NOISE-TITLE/, 'ARIA snapshot 含页面锚点');
          a.match(dump, /E2E_CONSOLE_ERROR_1/, 'consoleErrors 含注入错误');
        });
      },
    },
    {
      id: 'C06',
      name: `${M.click} 提交空表单`,
      async run(ctx) {
        return runScriptCase(ctx, 'C06', [
          {
            kind: 'tools',
            calls: [
              { name: M.navigate, args: { type: 'url', url: `${ctx.fixBase}/form` } },
              { name: M.click, args: { selector: '#go', element: '提交按钮' } },
            ],
          },
          { kind: 'final', content: 'CLICK-DONE' },
        ], async (a, _c, _dump) => {
          const ev = await waitForEvent('form-submit');
          a.that(ev.value === '', `空输入提交值应为空串，实际=${JSON.stringify(ev.value)}`);
        });
      },
    },
    {
      id: 'C07',
      name: `${M.type} 输入提交复合链路`,
      async run(ctx) {
        return runScriptCase(ctx, 'C07', [
          {
            kind: 'tools',
            calls: [
              { name: M.navigate, args: { type: 'url', url: `${ctx.fixBase}/form` } },
              { name: M.type, args: { selector: '#q', text: 'e2e-typed', submit: true } },
            ],
          },
          { kind: 'final', content: 'TYPE-DONE' },
        ], async (a, _c, _dump) => {
          const ev = await waitForEvent('form-submit');
          a.that(ev.value === 'e2e-typed', `提交值应=e2e-typed，实际=${JSON.stringify(ev.value)}`);
        });
      },
    },
    {
      id: 'C08',
      name: `${M.hover} 悬停触发菜单`,
      async run(ctx) {
        return runScriptCase(ctx, 'C08', [
          {
            kind: 'tools',
            calls: [
              { name: M.navigate, args: { type: 'url', url: `${ctx.fixBase}/hover-menu` } },
              { name: M.hover, args: { selector: '#trigger', element: '悬停触发器' } },
            ],
          },
          { kind: 'final', content: 'HOVER-DONE' },
        ], async (a, _c, _dump) => {
          const ev = await waitForEvent('mouseenter');
          a.that(ev.value === 'trigger', `mouseenter 上报异常: ${JSON.stringify(ev.value)}`);
        });
      },
    },
    {
      id: 'C09',
      name: `${M.drag} 列表拖拽换位`,
      async run(ctx) {
        return runScriptCase(ctx, 'C09', [
          {
            kind: 'tools',
            calls: [
              { name: M.navigate, args: { type: 'url', url: `${ctx.fixBase}/drag` } },
              { name: M.drag, args: { fromSelector: '#item-a', toSelector: '#item-c', fromElement: 'A', toElement: 'C' } },
            ],
          },
          { kind: 'final', content: 'DRAG-DONE' },
        ], async (a, _c, _dump) => {
          const ev = await waitForEvent('dnd-order');
          const order = ev.value as string[];
          a.that(Array.isArray(order) && order.join(',') !== 'item-a,item-b,item-c',
            `顺序应变化，实际=${JSON.stringify(order)}`);
        });
      },
    },
    {
      id: 'C10',
      name: `${M.shot} 截图产物校验`,
      async run(ctx) {
        return runScriptCase(ctx, 'C10', [
          {
            kind: 'tools',
            calls: [
              { name: M.navigate, args: { type: 'url', url: `${ctx.fixBase}/form` } },
              { name: M.shot },
            ],
          },
          { kind: 'final', content: 'SHOT-DONE' },
        ], async (a, c, dump) => {
          const file = await extractScreenshot(dump, c.artifactsDir, 'C10-screenshot');
          a.that(file !== null, '截图中 base64 图片数据缺失或魔数非法');
        });
      },
    },
    {
      id: 'C11',
      name: `${M.dialog} confirm 接受回显`,
      async run(ctx) {
        return runScriptCase(ctx, 'C11', [
          {
            kind: 'tools',
            calls: [
              { name: M.navigate, args: { type: 'url', url: `${ctx.fixBase}/dialog` } },
              { name: M.click, args: { selector: '#btn-confirm', element: 'confirm 按钮' } },
              { name: M.dialog, args: { acceptModal: true } },
              { name: M.read },
            ],
          },
          { kind: 'final', content: 'DIALOG-DONE' },
        ], async (a, _c, dump) => {
          a.match(dump, /CONFIRM-ECHO:ACCEPTED/, 'confirm 对话框被接受并回显');
        });
      },
    },
    {
      id: 'C12',
      name: `${M.runCode} 三态（正常/slow/沙箱拒绝）`,
      async run(ctx) {
        return runScriptCase(ctx, 'C12', [
          {
            kind: 'tools',
            calls: [
              { name: M.navigate, args: { type: 'url', url: `${ctx.fixBase}/form` } },
              { name: M.runCode, args: { code: 'return await page.evaluate(function(){return document.title})' } },
            ],
          },
          { kind: 'final', content: 'CODE-DONE' },
        ], async (a, c, dump) => {
          a.match(dump, /E2E-FORM/, 'code 执行返回页面标题');

          // info slow 任务子轮次（ID 须匹配 mock 的 [E2E:C\d+] 解析，不能带字母后缀）
          const dumpB = await executeCase(c, 'C121', [
            {
              kind: 'tools',
              calls: [
                { name: M.navigate, args: { type: 'url', url: `${c.fixBase}/slow-task` } },
                { name: M.runCode, args: { code: "await page.click('#slow'); return 'clicked'" } },
              ],
            },
            { kind: 'final', content: 'SLOW-WAIT-DONE' },
          ]);
          void dumpB;
          try {
            const ev = await waitForEvent('slow-done', 40000);
            a.that(ev.value === 'DONE-42', `slow-done 应 DONE-42，实际=${JSON.stringify(ev.value)}`);
          } catch {
            a.failures.push('3 秒慢任务未在上报期限内完成（deferred 链路待人工确认）');
          }

          // info 沙箱逃逸拒绝子轮次
          const dumpC = await executeCase(c, 'C122', [
            { kind: 'tools', calls: [{ name: M.runCode, args: { code: 'return process.env.PATH' } }] },
            { kind: 'final', content: 'SANDBOX-DONE' },
          ]);
          const at = dumpC.indexOf('process.env.PATH');
          const tail = at >= 0 ? dumpC.slice(at, at + 3000) : dumpC;
          a.match(tail, /(错误|error|not defined|无法|denied|不允许)/i, '逃逸代码应被拒绝并返回错误信息');
        });
      },
    },
    {
      id: 'C13',
      name: '网络过滤联动拦截与恢复',
      async run(ctx) {
        await updateSettings(ctx.servePort, {
          networkFilterEnabled: true,
          allowedDomains: ['example.org'],
          deniedDomains: [],
        });
        const r = await runScriptCase(ctx, 'C13', [
          // info forceNew 绕过同 host 复用建议，使导航真正发生从而触发网络策略拒绝
          { kind: 'tools', calls: [{ name: M.openPage, args: { url: `${ctx.fixBase}/form`, forceNew: true } }] },
          { kind: 'final', content: 'NET-DONE' },
        ], async (a, _c, dump) => {
          const at = dump.indexOf('[E2E:C13]');
          const tail = at >= 0 ? dump.slice(at) : dump;
          // info 拒绝原因来自 EdgeNetworkFilter（中英文措辞均需覆盖）
          a.match(tail, /(网络策略|EDGE_NETWORK_DENIED|denied|拒绝|无法|not in allow list|blocked)/i, '访问 127.0.0.1 被策略拒绝');
        });
        // info 收尾恢复默认放行
        await updateSettings(ctx.servePort, {
          networkFilterEnabled: false,
          allowedDomains: [],
          deniedDomains: [],
        });
        return r;
      },
    },
    {
      id: 'C14',
      name: '会话清除回收后再重建',
      async run(ctx) {
        await clearSession(ctx.servePort, ctx.conversationId);
        return runScriptCase(ctx, 'C14', [
          { kind: 'final', content: 'REBUILD-OK' },
        ], async (a, _c, dump) => {
          a.match(dump, /REBUILD-OK/, '清除后会话重建成功');
        });
      },
    },
  ];
}

// info 审批模式探测（C00 贯通桩）：确认 auto 是否贯通至策略层
export async function probeApprovalMode(
  servePort: number,
  conversationId: string,
  tabId?: string,
): Promise<'auto' | 'plan-b'> {
  registerCaseScript('C00', [{ kind: 'final', content: 'C00-OK' }]);
  const { topicId } = await chatStream(servePort, {
    message: '[E2E:C00] 贯通桩',
    conversationId,
    permissionMode: 'auto',
    modelId: 'e2e-mock',
    tabId,
  });

  // info 观察是否进入审批等待（15 秒窗口）
  let sawApproval = false;
  for (let i = 0; i < 30; i++) {
    const snap = await inspectTopic(servePort, topicId);
    if (snap?.executions.some((e) => e.awaitingApproval)) {
      sawApproval = true;
      break;
    }
    if (snap?.status === 'done') break;
    await new Promise((r) => setTimeout(r, 500));
  }
  if (!sawApproval) return 'auto';

  // info 已进入审批等待 → 权限模式未贯通，改用 Plan-B UI 点击；此桩对话放弃
  return 'plan-b';
}

// info 失败诊断快照导出
export function diagnosisContext(): Record<string, unknown> {
  return { lastLlmRequest: getLastLlmRequest() };
}
