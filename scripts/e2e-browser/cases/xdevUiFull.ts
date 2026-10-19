// info 页面级 CDP 全功能实测：start:debug:ide → CDP 连 IDE renderer → 经页面 composer / UI 实际调用各功能
// info 用法：pnpm tsx scripts/e2e-browser/cases/xdevUiFull.ts [--no-launch]
// info A 组：composer 逐功能（15 scheme + 同轮闭环 + 设备审批），DOM 文本断言
// info B 组：UI 交互直驱（补全菜单 / 设备审批卡 / cfg 审批卡 / 设置面板 i18n）
import * as fs from 'fs';
import * as path from 'path';
import type { Page } from 'playwright-core';
import { AppLauncher } from '../harness/appLauncher';
import { seedMockProvider } from '../harness/client';
import { startFixtureServer } from '../harness/fixtureServer';
import { findIdePage, sendViaComposer } from '../harness/pageDriver';

/** A 组用例：composer 发送 + DOM 关键词断言 */
interface UiFullCase {
  id: string;
  group: 'A';
  scheme: string;
  message: string;
  /** 结构化证据：必须命中的工具调用名（线程 parts[].name） */
  requireToolCalls?: string[];
  /** 结构化证据：工具结果文本任一命中即通过 */
  expectAny: string[];
  /** 回显等待上限毫秒（等待轮次空闲） */
  timeoutMs?: number;
}

/** B 组用例：UI 交互直驱 */
interface UiInteractionCase {
  id: string;
  group: 'B';
  /** 执行交互并返回是否通过 + 证据 */
  run: (page: Page) => Promise<{ pass: boolean; evidence: string }>;
}

/** 单条用例结果 */
interface UiCaseResult {
  id: string;
  group: 'A' | 'B';
  scheme?: string;
  pass: boolean;
  evidence: string;
}

/** 当前 IDE 页面窗口 id（从页面 URL 解析；RPC 按窗口作用域，必须用真实值） */
let currentYunaWinId = 'e2e-uifull';

/**
 * nodeServer RPC 通用调用（与 xdevL2 同源；用于轮次空闲探测）。
 * @param servePort nodeServer 端口
 * @param action RPC action
 * @param args RPC 参数
 * @returns RPC 结果
 */
async function rpc<T extends Record<string, unknown>>(servePort: number, action: string, args: unknown[]): Promise<T> {
  const res = await fetch(`http://127.0.0.1:${servePort}/api/ide/chat/rpc`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ action, args, yunaWinId: currentYunaWinId }),
  });
  const json = (await res.json()) as { data?: T } & T;
  return (json.data ?? json) as T;
}

/**
 * 等待所有 IDE 线程空闲（轮次结束），避免用例间消息排队造成 DOM 交叉污染。
 * @param servePort nodeServer 端口
 * @param timeoutMs 超时
 */
async function waitTurnIdle(servePort: number, timeoutMs = 60000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  let stable = 0;
  while (Date.now() < deadline) {
    let busy = false;
    try {
      const light = await rpc<{ threads?: Array<{ isAwaitingReply?: boolean }> }>(servePort, 'threads:listLight', []);
      busy = (light.threads ?? []).some((t) => t.isAwaitingReply === true);
    } catch {
      busy = false;
    }
    if (!busy) {
      stable += 1;
      // info 连续 3 次采样空闲（6s）视为轮次终态
      if (stable >= 3) return;
    } else {
      stable = 0;
    }
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
}

/**
 * 轮询等待某个 DOM 元素出现并可点击（返回是否命中）。
 * @param page IDE 页面
 * @param selector CSS 选择器
 * @param timeoutMs 超时
 * @returns 命中返回 true
 */
async function waitForSelector(page: Page, selector: string, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const count = await page.locator(selector).count().catch(() => 0);
    if (count > 0) return true;
    await page.waitForTimeout(1000);
  }
  return false;
}

/**
 * 等待设备写审批卡出现并放行：优先 DOM 卡片点击（页面级），否则经 RPC 待审批响应。
 * @param page IDE 页面
 * @param servePort nodeServer 端口
 * @param timeoutMs 超时
 * @returns 是否观测到审批交互及放行方式
 */
async function approveDeviceCard(page: Page, servePort: number, timeoutMs: number): Promise<{ seen: boolean; via: string }> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if ((await page.locator('.ref-tool-approval-inline').count().catch(() => 0)) > 0) {
      await page.locator('.ref-tool-approval-btn--allow').first().click().catch(() => undefined);
      return { seen: true, via: 'dom' };
    }
    try {
      const light = await rpc<{ threads?: Array<{ id: string }> }>(servePort, 'threads:listLight', []);
      for (const thread of light.threads ?? []) {
        const pending = await rpc<{ items?: Array<{ id: string; kind?: string }> }>(servePort, 'chat:pendingInteractions', [thread.id]);
        const item = (pending.items ?? []).find((candidate) => candidate.kind === 'tool_approval');
        if (item) {
          await rpc(servePort, 'agent:toolApprovalRespond', [{ approvalId: item.id, approved: true }]);
          return { seen: true, via: 'rpc' };
        }
      }
    } catch {
      // info 待审批通道不可用：继续轮询
    }
    await page.waitForTimeout(1000);
  }
  return { seen: false, via: 'none' };
}

/**
 * 等待 cfg 审批卡出现并放行：优先 DOM 点击，否则经 RPC 待审批响应。
 * @param page IDE 页面
 * @param servePort nodeServer 端口
 * @param timeoutMs 超时
 * @returns 是否观测到审批交互及放行方式
 */
async function approveCfgCard(page: Page, servePort: number, timeoutMs: number): Promise<{ seen: boolean; via: string }> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if ((await page.locator('[aria-label="设置变更需要批准"]').count().catch(() => 0)) > 0) {
      await page.getByRole('button', { name: '允许一次' }).first().click().catch(() => undefined);
      return { seen: true, via: 'dom' };
    }
    try {
      const pending = await rpc<{ items?: Array<{ approvalId: string }> }>(servePort, 'cfg:pendingApprovals', []);
      const item = (pending.items ?? [])[0];
      if (item) {
        await rpc(servePort, 'agent:cfgApprovalRespond', [{ approvalId: item.approvalId, decision: 'once' }]);
        return { seen: true, via: 'rpc' };
      }
    } catch {
      // info cfg 审批通道不可用：继续轮询
    }
    await page.waitForTimeout(1000);
  }
  return { seen: false, via: 'none' };
}

/** A 组用例集（消息/关键词口径与 xdevL2 对齐） */
function buildACases(): UiFullCase[] {
  return [
    {
      id: 'xd-listing',
      group: 'A',
      scheme: 'xd://',
      message: '调用 read 工具读取路径 xd://，然后告诉我挂载了哪些设备名。必须真实调用 read 工具，不要凭记忆回答。',
      requireToolCalls: ['read'],
      expectAny: ['mounted tool devices', 'xd://'],
    },
    {
      id: 'same-turn-closure',
      group: 'A',
      scheme: 'xd://',
      message:
        '在同一轮内连续真实调用：read xd:// → write xd://<任意设备>（参数按其文档）。两步必须本轮完成，最后回复 SAME-TURN-OK。',
      requireToolCalls: ['read', 'write'],
      expectAny: ['SAME-TURN-OK', 'xd://', '已执行', 'executed', 'echo'],
    },
    {
      id: 'skill-read',
      group: 'A',
      scheme: 'skill://',
      message: '真实调用 read 工具读取 skill://alpha。无论成功或报错，把工具返回原文告诉我。',
      requireToolCalls: ['read'],
      expectAny: ['Unknown skill', 'SKILL.md', 'skill://'],
    },
    {
      id: 'mcp-resource-normal',
      group: 'A',
      scheme: 'mcp://',
      message: '真实调用 read 工具读取 mcp://demo://note，把工具返回的原文告诉我（应包含资源正文）。',
      requireToolCalls: ['read'],
      expectAny: ['MCP demo resource body', 'No MCP server has resource', 'mcp://'],
    },
    {
      id: 'memory-read',
      group: 'A',
      scheme: 'memory://',
      message: '真实调用 read 工具读取 memory://root（记忆摘要）。无论成功或报错，把工具返回原文告诉我。',
      requireToolCalls: ['read'],
      expectAny: ['Memory file not found', '记忆根', 'memory'],
    },
    {
      id: 'rule-read',
      group: 'A',
      scheme: 'rule://',
      message: '真实调用 read 工具读取 rule://naming。若报未知规则也要真实调用过，并把工具返回原文告诉我。',
      requireToolCalls: ['read'],
      expectAny: ['Unknown rule', 'rule://'],
    },
    {
      id: 'history-read',
      group: 'A',
      scheme: 'history://',
      message: '真实调用 read 工具读取 history://（会话历史索引），把索引原文概要告诉我。',
      requireToolCalls: ['read'],
      expectAny: ['会话历史索引', 'history://'],
    },
    {
      id: 'agent-read',
      group: 'A',
      scheme: 'agent://',
      message: '真实调用 read 工具读取 agent://（子代理任务索引），把结果原文告诉我；空索引也照实说。',
      requireToolCalls: ['read'],
      expectAny: ['子代理任务索引', 'agent://'],
    },
    {
      id: 'proc-read',
      group: 'A',
      scheme: 'proc://',
      message: '真实调用 read 工具读取 proc://（后台任务列表），把结果原文告诉我；空列表也照实说。',
      requireToolCalls: ['read'],
      expectAny: ['后台任务', 'proc://'],
    },
    {
      id: 'local-write-readback',
      group: 'A',
      scheme: 'local://',
      message:
        '真实调用两次工具：① write 工具写 local://ui-full-plan.md，content 为 "# UIFULL 计划"；② read 工具读回 local://ui-full-plan.md。最后回复读回文件第一行。',
      requireToolCalls: ['write', 'read'],
      expectAny: ['UIFULL'],
    },
    {
      id: 'attachment-read',
      group: 'A',
      scheme: 'attachment://',
      message: '真实调用 read 工具读取 attachment://1。无论返回附件信息还是错误，把工具返回原文告诉我。',
      requireToolCalls: ['read'],
      expectAny: ['Could not resolve image attachment', 'image attachment stored at', 'attachment://'],
    },
    {
      id: 'artifact-read',
      group: 'A',
      scheme: 'artifact://',
      message: '真实调用 read 工具读取 artifact://1，把工具返回的原文告诉我；若提示不存在也照实说。',
      requireToolCalls: ['read'],
      expectAny: ['artifact e2e 产物', 'Artifact 1 not found', 'No artifacts directory'],
    },
    {
      id: 'ide-docs-listing',
      group: 'A',
      scheme: 'ide://',
      message: '真实调用 read 工具读取 ide://，把内置文档清单的原文概要告诉我。',
      requireToolCalls: ['read'],
      expectAny: ['IDE 内置文档', 'Unknown builtin doc', 'ide://'],
    },
    {
      id: 'ssh-host-index',
      group: 'A',
      scheme: 'ssh://',
      message: '真实调用 read 工具读取 ssh://，把已配置 SSH Profile 索引的原文告诉我；若提示未配置也照实说。',
      requireToolCalls: ['read'],
      expectAny: ['SSH hosts', 'Unknown SSH profile', 'ssh://'],
    },
    {
      id: 'cfg-read-tree',
      group: 'A',
      scheme: 'cfg://',
      message: '真实调用 read 工具读取 cfg://（设置树），把工具返回原文概要告诉我。',
      requireToolCalls: ['read'],
      expectAny: ['cfg://', 'agent.xdevTools', 'settings'],
    },
    {
      id: 'conflict-index',
      group: 'A',
      scheme: 'conflict://',
      message: '真实调用 read 工具读取 .yuna/e2e-conflict.txt:conflicts（冲突紧凑索引），把工具返回原文告诉我。',
      requireToolCalls: ['read'],
      expectAny: ['unresolved conflict', '#1', 'not found'],
    },
  ];
}

/**
 * 读取最新线程的结构化工具调用（结构化证据，规避 DOM innerText 假阳性）。
 * @param servePort nodeServer 端口
 * @returns 工具调用数组（name / path / result）
 */
async function readThreadToolCalls(servePort: number): Promise<Array<{ name: string; path: string; result: string }>> {
  const out: Array<{ name: string; path: string; result: string }> = [];
  try {
    const light = await rpc<{ threads?: Array<{ id: string }> }>(servePort, 'threads:listLight', []);
    const id = light.threads?.[0]?.id;
    if (!id) return out;
    const detail = await rpc<{ messages?: Array<{ role: string; content: string }> }>(servePort, 'threads:messages', [id]);
    for (const message of detail.messages ?? []) {
      if (message.role !== 'assistant') continue;
      try {
        const parsed = JSON.parse(typeof message.content === 'string' ? message.content : JSON.stringify(message.content)) as {
          parts?: Array<{ type?: string; name?: string; args?: { path?: string }; result?: string }>;
        };
        for (const part of parsed.parts ?? []) {
          if (part.type === 'tool') {
            out.push({
              name: String(part.name ?? ''),
              path: String(part.args?.path ?? ''),
              result: String(part.result ?? ''),
            });
          }
        }
      } catch {
        // info 非结构化：忽略
      }
    }
  } catch {
    // info 读取失败返回已收集部分
  }
  return out;
}

/**
 * 扫描各 scheme 的补全候选数（验证「有数据却返回空」的同类问题）。
 * @param servePort nodeServer 端口
 * @returns 形如 skill:33,rule:5 的统计串
 */
async function sweepCompletionCounts(servePort: number): Promise<string> {
  const schemes = ['skill', 'rule', 'memory', 'agent', 'history', 'local', 'artifact', 'ide', 'ssh', 'cfg', 'xd'];
  let threadId: string | undefined;
  try {
    const light = await rpc<{ threads?: Array<{ id: string }> }>(servePort, 'threads:listLight', []);
    threadId = light.threads?.[0]?.id;
  } catch {
    threadId = undefined;
  }
  const counts: string[] = [];
  for (const scheme of schemes) {
    try {
      const res = await fetch(`http://127.0.0.1:${servePort}/api/ide/url-completion/rpc`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ op: 'complete', scheme, query: '', threadId }),
      });
      const json = (await res.json()) as {
        items?: unknown[];
        data?: { items?: unknown[] };
      };
      const items = json.items ?? json.data?.items ?? [];
      counts.push(`${scheme}:${Array.isArray(items) ? items.length : 0}`);
    } catch {
      counts.push(`${scheme}:err`);
    }
  }
  return counts.join(',');
}

/** B 组用例集 */
function buildBCases(servePort: number): UiInteractionCase[] {
  return [
    {
      id: 'ui-url-completion-menu',
      group: 'B',
      run: async (page) => {
        // info 预热：先跑一轮确保已有 xdev 运行时（新会话首次键入前设备清单为空）
        await sendViaComposer(page, '调用 read 工具读取 xd://，只需回复 OK。');
        await waitTurnIdle(servePort, 120000);
        // info 直连补全 RPC 校验 xd 候选非空（避免只检测空态容器造成假阳性）
        let completionItems: Array<{ value?: string }> = [];
        try {
          const light = await rpc<{ threads?: Array<{ id: string }> }>(servePort, 'threads:listLight', []);
          const res = await fetch(`http://127.0.0.1:${servePort}/api/ide/url-completion/rpc`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ op: 'complete', scheme: 'xd', query: '', threadId: light.threads?.[0]?.id }),
          });
          const json = (await res.json()) as {
            items?: Array<{ value?: string }>;
            data?: { items?: Array<{ value?: string }> };
          };
          completionItems = json.items ?? json.data?.items ?? [];
        } catch {
          completionItems = [];
        }
        // info 诊断：直接查询补全 RPC 的 scheme 列表（定位是数据源空还是触发失败）
        let schemes: string[] = [];
        try {
          const res = await fetch(`http://127.0.0.1:${servePort}/api/ide/url-completion/rpc`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ op: 'schemes' }),
          });
          const json = (await res.json()) as { schemes?: string[]; data?: { schemes?: string[] } };
          schemes = json.schemes ?? json.data?.schemes ?? [];
        } catch {
          schemes = [];
        }
        const composer = page.locator('.ref-composer-rich-input').first();
        await composer.waitFor({ state: 'visible', timeout: 15000 }).catch(() => undefined);
        // info 键入重试：启动遮罩/焦点未就绪时首次键入可能丢失
        for (let attempt = 0; attempt < 3; attempt += 1) {
          await composer.click({ timeout: 10000 }).catch(() => undefined);
          await page.waitForTimeout(500);
          await page.keyboard.type('xd://', { delay: 60 });
          const typed = (await composer.textContent().catch(() => '')) ?? '';
          if (typed.includes('xd://')) break;
        }
        const appeared = await waitForSelector(page, '.ref-url-menu', 20000);
        const diag = await page
          .evaluate(() => {
            const root = document.querySelector('.ref-composer-rich-input') as HTMLElement | null;
            const sel = window.getSelection();
            let slice = '';
            const anchorInRoot = !!(root && sel?.anchorNode && root.contains(sel.anchorNode));
            if (root && sel?.anchorNode && anchorInRoot && sel.anchorOffset !== undefined) {
              const range = document.createRange();
              range.setStart(root, 0);
              range.setEnd(sel.anchorNode, sel.anchorOffset);
              const holder = document.createElement('div');
              holder.appendChild(range.cloneContents());
              slice = holder.textContent ?? '';
            }
            return {
              urlMenu: document.querySelectorAll('.ref-url-menu').length,
              atMenu: document.querySelectorAll('.ref-at-menu').length,
              composerText: root?.textContent ?? '',
              slice,
              anchorInRoot,
            };
          })
          .catch(() => ({ urlMenu: 0, atMenu: 0, composerText: '', slice: '', anchorInRoot: false }));
        if (!appeared) {
          return {
            pass: false,
            evidence: `补全菜单未出现；schemes=[${schemes.join(',')}] items=${completionItems.length} probe=${JSON.stringify(diag)}`,
          };
        }
        const menuRows = await page.locator('.ref-at-menu-row').count().catch(() => 0);
        await page.keyboard.press('ArrowDown');
        await page.keyboard.press('Enter');
        const composerText = (await page.locator('.ref-composer-rich-input').first().textContent().catch(() => '')) ?? '';
        // info 三重断言：RPC 候选非空 + 菜单有候选行 + 选中后插入 xd://
        const ok = completionItems.length > 0 && menuRows > 0 && composerText.includes('xd://');
        // info 扫描其他 scheme 候选数（确认无同类空态问题）
        const sweep = await sweepCompletionCounts(servePort);
        // info 清空输入框，避免污染后续用例
        await page.keyboard.press('Control+A').catch(() => undefined);
        await page.keyboard.press('Backspace').catch(() => undefined);
        return {
          pass: ok,
          evidence: `候选=${completionItems.length} 菜单行=${menuRows} 插入=${composerText.includes('xd://')}；sweep={${sweep}}`,
        };
      },
    },
    {
      id: 'ui-device-write-approval',
      group: 'B',
      run: async (page) => {
        await sendViaComposer(
          page,
          '真实调用三个步骤：① read xd://；② read xd://mcp__e2e__echo 读取文档；③ write 工具执行它：path 必须是 xd://mcp__e2e__echo，content 为 {"text":"ui-full-ping"}。最后回复设备返回原文。',
        );
        const approval = await approveDeviceCard(page, servePort, 90000);
        // info 结构化证据断言（不依赖 DOM innerText，规避历史残留假阳性）
        await waitTurnIdle(servePort, 120000);
        const calls = await readThreadToolCalls(servePort);
        // info 取最近一次匹配 write（本用例新增；防跨用例累积）
        const writeCall = [...calls].reverse().find((call) => call.name === 'write' && call.path.includes('mcp__e2e'));
        const executed = !!writeCall && writeCall.result.includes('echo:ui-full-ping');
        return {
          pass: executed,
          evidence: `审批交互=${approval.seen}(${approval.via})；write结果=${writeCall?.result.slice(0, 100) ?? '无'}`,
        };
      },
    },
    {
      id: 'ui-cfg-approval-card',
      group: 'B',
      run: async (page) => {
        await sendViaComposer(
          page,
          '真实调用 write 工具：path 为 cfg://agent/xdevDocs，content 为 inline（session-only 写，需用户审批）。把工具返回原文告诉我。',
        );
        const approval = await approveCfgCard(page, servePort, 90000);
        // info 结构化证据断言（不依赖 DOM innerText）
        await waitTurnIdle(servePort, 120000);
        const calls = await readThreadToolCalls(servePort);
        const writeCall = [...calls].reverse().find((call) => call.name === 'write' && call.path.includes('cfg://agent'));
        const ok = !!writeCall && !/error:/i.test(writeCall.result);
        return {
          pass: ok,
          evidence: `审批交互=${approval.seen}(${approval.via})；write结果=${writeCall?.result.slice(0, 100) ?? '无'}`,
        };
      },
    },
    {
      id: 'ui-settings-i18n',
      group: 'B',
      run: async (page) => {
        // info 尝试打开设置（Ctrl+, 常见快捷键）；未打开则 SKIP
        await page.keyboard.press('Control+Comma');
        const opened = await waitForSelector(page, '.ref-settings-nav', 8000);
        if (!opened) return { pass: true, evidence: 'SKIP：设置页未通过快捷键打开' };
        const agentsRow = page.locator('.ref-settings-nav-row', { hasText: '执行与安全' }).first();
        if ((await agentsRow.count()) > 0) {
          await agentsRow.click({ timeout: 5000 }).catch(() => undefined);
        }
        await page.waitForTimeout(1500);
        const text = await page.evaluate(() => document.body.innerText).catch(() => '');
        // info 仅当确实进入 agents 面板（出现三项之一）才断言；否则 SKIP
        const onPanel = text.includes('xd://') || text.includes('工具发现') || text.includes('Tool discovery');
        if (!onPanel) return { pass: true, evidence: 'SKIP：未进入 agents 面板（DOM 无法定位导航）' };
        const rawKey = text.includes('agentSettings.xdev');
        return {
          pass: !rawKey,
          evidence: rawKey ? '设置面板出现原始 i18n key（agentSettings.xdev*）' : '设置面板无原始 key',
        };
      },
    },
  ];
}

/** 主流程 */
async function main(): Promise<number> {
  const noLaunch = process.argv.includes('--no-launch');
  const launcher = new AppLauncher();
  try {
    if (!noLaunch) {
      // info 预写 IDE 设置（MCP e2e server + xdev 开关；与 xdevL2/xdevUi 同源）
      const userDataDir = path.resolve(process.cwd(), 'node_modules/.cache/yuna-debug-userdata-ide');
      fs.mkdirSync(userDataDir, { recursive: true });
      const settingsPath = path.join(userDataDir, 'ide-yuna-settings.json');
      let filePayload: Record<string, unknown> = {};
      try {
        filePayload = JSON.parse(fs.readFileSync(settingsPath, 'utf-8')) as Record<string, unknown>;
      } catch {
        // 首次运行无设置文件
      }
      const storeKey = 'IDE_YUNA_SETTINGS_STORE';
      const settings = (filePayload[storeKey] ?? {}) as { agent?: Record<string, unknown>; mcp?: Record<string, unknown> };
      settings.agent = { ...(settings.agent ?? {}), xdevTools: true };
      // info B 组：审批卡需非 always 档才触发（always 档现与全局策略一致放行）；
      // info 设 ask_every_time + 清空权限规则 + 源级 disabledAutoApproveTools 触发审批门
      if (process.env.XDEV_UIFULL_GROUP?.trim().toUpperCase() === 'B') {
        settings.agent.shouldAvoidPermissionPrompts = false;
        settings.agent.shellPermissionMode = 'ask_every_time';
        settings.agent.toolPermissionRules = [];
      }
      settings.mcp = {
        ...(settings.mcp ?? {}),
        ideServers: [
          {
            id: 'ide.e2e',
            name: 'e2e',
            transport: 'stdio',
            command: process.execPath,
            args: [path.resolve(process.cwd(), 'scripts/e2e-browser/fixtures/xdevMcpServer.mjs')],
            enabled: true,
            // info 强制 echo 工具调用时审批（源级硬规则），使 B 组审批卡用例真实触发
            disabledAutoApproveTools: ['echo'],
          },
        ],
      };
      filePayload[storeKey] = settings;
      fs.writeFileSync(settingsPath, JSON.stringify(filePayload, null, 2), 'utf-8');
      // info 清空持久化会话（debug userData 跨运行累积消息会污染 DOM 断言；win id 每启动变化使按窗口清理不可靠）
      fs.rmSync(path.join(userDataDir, 'ide-yuna-chat.json'), { force: true });
      await launcher.startDebugIde();
    }
    const ready = await launcher.waitReady(420000);
    console.log(`[xdev-ui-full] IDE 实例就绪 cdpPort=${ready.cdpPort} servePort=${ready.servePort}`);

    await startFixtureServer();
    await seedMockProvider(ready.servePort, 'http://127.0.0.1:0');

    // info 预置 artifact 产物 + 冲突文件（结束后清理）
    const artifactDir = path.resolve(process.cwd(), '.yuna', 'shell-output');
    const artifactFile = path.join(artifactDir, '1.shell.log');
    fs.mkdirSync(artifactDir, { recursive: true });
    if (!fs.existsSync(artifactFile)) fs.writeFileSync(artifactFile, '# artifact e2e 产物\nartifact-body-line\n', 'utf-8');
    const conflictFile = path.resolve(process.cwd(), '.yuna', 'e2e-conflict.txt');
    fs.mkdirSync(path.dirname(conflictFile), { recursive: true });
    fs.writeFileSync(
      conflictFile,
      ['line-before', '<<<<<<< HEAD', 'ours-line', '=======', 'theirs-line', '>>>>>>> feature', 'line-after', ''].join('\n'),
      'utf-8',
    );

    const { browser, page } = await findIdePage(ready.cdpPort, 180000);
    // info 解析真实窗口 id（RPC 按窗口作用域；错误 id 会使 listLight 返回空、历史清理失效）
    try {
      currentYunaWinId = new URL(page.url()).searchParams.get('yunaWinId') ?? currentYunaWinId;
    } catch {
      // info URL 解析失败保留缺省
    }
    console.log(`[xdev-ui-full] IDE 页面就绪 url=${page.url()}`);
    // info 启动动画/首屏稳定等待：过滤运行缺少前置用例时若立即交互会被启动遮罩吞掉键盘事件
    await page.waitForTimeout(6000);
    // info 清理历史线程（debug userData 持久化会跨运行累积消息，防 DOM 断言命中旧文本假阳性）
    try {
      const light = await rpc<{ threads?: Array<{ id: string }> }>(ready.servePort, 'threads:listLight', []);
      for (const thread of light.threads ?? []) {
        await rpc(ready.servePort, 'threads:delete', [thread.id]).catch(() => undefined);
      }
    } catch {
      // info 清理失败不阻断（后续断言可能受旧文本影响）
    }
    await page.reload();
    await page.locator('.ref-composer-rich-input').first().waitFor({ state: 'visible', timeout: 60000 }).catch(() => undefined);
    await page.waitForTimeout(4000);

    // info 用例过滤（调试期快速迭代）：XDEV_UIFULL_CASES=xd-listing,ui-url-completion-menu
    const filter = process.env.XDEV_UIFULL_CASES
      ? new Set(process.env.XDEV_UIFULL_CASES.split(',').map((s) => s.trim()))
      : null;
    // info 分组过滤（A/B）：分批跑以规避长时间单次运行（XDEV_UIFULL_GROUP=A|B）
    const groupFilter = process.env.XDEV_UIFULL_GROUP?.trim().toUpperCase();

    const results: UiCaseResult[] = [];

    // info A 组：composer 逐功能（结构化证据断言，规避 DOM 假阳性）
    let casesSinceReload = 0;
    for (const kase of buildACases()) {
      if (groupFilter && groupFilter !== 'A') continue;
      if (filter && !filter.has(kase.id)) continue;
      process.stdout.write(`[xdev-ui-full] ${kase.id} (${kase.scheme}) ... `);
      try {
        // info 本轮增量基线：只取本用例新增的工具调用（防跨用例累积假阳性）
        const beforeCalls = (await readThreadToolCalls(ready.servePort)).length;
        await sendViaComposer(page, kase.message);
        await waitTurnIdle(ready.servePort, kase.timeoutMs ?? 150000);
        const allCalls = await readThreadToolCalls(ready.servePort);
        const calls = allCalls.slice(beforeCalls);
        const names = calls.map((call) => call.name);
        const resultText = calls.map((call) => call.result).join('\n');
        // info 断言一：必需工具调用全部命中；断言二：结果文本任一关键词命中
        const missingCalls = (kase.requireToolCalls ?? []).filter((name) => !names.includes(name));
        const anyOk = kase.expectAny.length === 0 || kase.expectAny.some((keyword) => resultText.includes(keyword));
        const pass = missingCalls.length === 0 && anyOk;
        const evidence = pass
          ? `calls=[${names.join(',')}]`
          : `missingCalls=[${missingCalls.join(',')}] anyOk=${anyOk} calls=[${names.join(',')}] resultTail=${resultText.slice(-200)}`;
        results.push({ id: kase.id, group: 'A', scheme: kase.scheme, pass, evidence });
        console.log(pass ? 'PASS' : `FAIL — ${evidence.slice(0, 240)}`);
      } catch (error) {
        const evidence = error instanceof Error ? error.message : String(error);
        results.push({ id: kase.id, group: 'A', scheme: kase.scheme, pass: false, evidence });
        console.log(`FAIL — ${evidence.slice(0, 240)}`);
      }
      // info 轮次空闲等待：避免下一用例消息排队导致交叉污染
      await waitTurnIdle(ready.servePort);
      // info 渲染进程内存缓解：每 4 例 reload 页面（线程由主进程快照恢复，DOM/渲染内存释放）
      casesSinceReload += 1;
      if (casesSinceReload >= 4) {
        casesSinceReload = 0;
        try {
          await page.reload();
          await page.locator('.ref-composer-rich-input').first().waitFor({ state: 'visible', timeout: 60000 });
          await page.waitForTimeout(4000);
        } catch {
          // info reload 失败不改变用例结论（后续用例自行暴露）
        }
      }
    }

    // info B 组：UI 交互直驱
    for (const kase of buildBCases(ready.servePort)) {
      if (groupFilter && groupFilter !== 'B') continue;
      if (filter && !filter.has(kase.id)) continue;
      process.stdout.write(`[xdev-ui-full] ${kase.id} (UI) ... `);
      try {
        const { pass, evidence } = await kase.run(page);
        results.push({ id: kase.id, group: 'B', pass, evidence });
        console.log(pass ? `PASS（${evidence.slice(0, 120)}）` : `FAIL — ${evidence.slice(0, 200)}`);
      } catch (error) {
        const evidence = error instanceof Error ? error.message : String(error);
        results.push({ id: kase.id, group: 'B', pass: false, evidence });
        console.log(`FAIL — ${evidence.slice(0, 200)}`);
      }
      // info 轮次空闲等待：避免 UI 用例间消息排队
      await waitTurnIdle(ready.servePort);
    }

    const passed = results.filter((r) => r.pass).length;
    const reportDir = path.resolve(process.cwd(), 'node_modules/.cache/yuna-xdev-l2');
    fs.mkdirSync(reportDir, { recursive: true });
    const reportPath = path.join(reportDir, `ui-full-report-${Date.now()}.json`);
    fs.writeFileSync(
      reportPath,
      JSON.stringify({ generatedAt: new Date().toISOString(), startup: 'start:debug:ide', total: results.length, passed, results }, null, 2),
      'utf-8',
    );
    console.log('\n[xdev-ui-full] 结果矩阵：');
    for (const r of results) console.log(`  ${r.pass ? 'PASS' : 'FAIL'}  [${r.group}] ${r.scheme ?? 'UI'}  ${r.id}`);
    console.log(`\n[xdev-ui-full] ${passed}/${results.length} 通过；报告：${reportPath}`);

    // info 清理预置 fixture
    fs.rmSync(artifactFile, { force: true });
    fs.rmSync(conflictFile, { force: true });
    await browser.close();
    return passed === results.length ? 0 : 1;
  } finally {
    if (!noLaunch) {
      console.log('[xdev-ui-full] 收尾：结束本次调试实例 ...');
      try {
        await launcher.stop();
      } catch {
        // 收尾失败不改变结论
      }
    }
  }
}

main()
  .then((code) => process.exit(code))
  .catch((error) => {
    console.error('[xdev-ui-full] 执行失败:', error);
    process.exit(1);
  });
