// info xd:// 设备面 L2 真实模型实测（IDE agent 真实链路）：首期 10 scheme + 二期 artifact:// + P1 新增 ide://、ssh:// 挨个 + 同轮闭环
// info 调试指令：start:debug:ide（YUNA_DEBUG_STARTUP=ide，CDP 9223 / servePort 就绪探测）
// info 用法：pnpm tsx scripts/e2e-browser/cases/xdevL2.ts [--no-launch]
// info 链路：/ide/chat/rpc（threads:create → chat:send → threads:messages 轮询至轮终态）
// info 断言证据：会话增量内的结构化工具调用标记（<tool_call tool="read|write">）+ 结果文本中的 scheme 痕迹
import * as fs from 'fs';
import * as path from 'path';
import { AppLauncher } from '../harness/appLauncher';
import { seedMockProvider } from '../harness/client';
import { startFixtureServer } from '../harness/fixtureServer';

/** nodeServer RPC 通用调用（POST /api/ide/chat/rpc；requestBody 即请求体本身，handler 读 body.action/body.args） */
async function rpc<T extends Record<string, unknown>>(
  servePort: number,
  action: string,
  args: unknown[],
  yunaWinId = 'e2e-xdev-l2',
): Promise<T & { ok: boolean; error?: string }> {
  const res = await fetch(`http://127.0.0.1:${servePort}/api/ide/chat/rpc`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ action, args, yunaWinId }),
  });
  if (!res.ok) {
    throw new Error(`rpc ${action} HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
  }
  const json = (await res.json()) as { data?: T & { ok: boolean; error?: string } } & {
    data?: T & { ok: boolean; error?: string };
  };
  const payload = (json.data ?? json) as T & { ok: boolean; error?: string };
  if (!payload.ok) {
    throw new Error(`rpc ${action} failed: ${payload.error ?? 'unknown'}`);
  }
  return payload;
}

/** 线程消息形状（threads:messages 返回项） */
interface IdeRpcMessage {
  role: string;
  content: string;
  id: string;
}

/** 线程轻量行（threads:listLight 返回项；isAwaitingReply = 助手回复未到） */
interface IdeThreadLightRow {
  id: string;
  isAwaitingReply: boolean;
}

/** 待审批交互条目（chat:pendingInteractions 返回项） */
interface PendingInteraction {
  id: string;
  kind?: string;
  toolName?: string;
}

/**
 * 自动放行本轮触发的一级审批（审批闭环测试用）：
 * 轮询待审批条目，命中即经 agent:toolApprovalRespond 放行。
 * @returns 本次自动放行的审批数
 */
async function autoApprovePending(servePort: number, threadId: string, seen: Set<string>): Promise<number> {
  const pending = await rpc<{ items: PendingInteraction[] }>(servePort, 'chat:pendingInteractions', [threadId]);
  let approved = 0;
  for (const item of pending.items ?? []) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    if (item.kind !== 'tool_approval') continue;
    await rpc(servePort, 'agent:toolApprovalRespond', [{ approvalId: item.id, approved: true }]);
    approved += 1;
  }
  // info cfg 审批自动放行（cfg:// 写用例）：轮询进程级待审批并一次性放行
  try {
    const cfgPending = await rpc<{ items: Array<{ approvalId: string }> }>(servePort, 'cfg:pendingApprovals', []);
    for (const item of cfgPending.items ?? []) {
      const key = `cfg:${item.approvalId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      await rpc(servePort, 'agent:cfgApprovalRespond', [{ approvalId: item.approvalId, decision: 'once' }]);
      approved += 1;
    }
  } catch {
    // info cfg 审批通道不可用：不影响其他门
  }
  return approved;
}

/**
 * 轮询至本轮真实完成：线程 isAwaitingReply 转 false（助手已产出）+ 末条为 assistant
 * + 内容长度连续稳定。修复「user 消息落库后无 assistant 即被判终态」的误判。
 * 轮询期间自动放行待审批（审批闭环用例），返回放行计数。
 * 单用例超时 3 分钟（快速失败，避免长跑卡住后续用例）。
 */
async function waitTurnDone(
  servePort: number,
  threadId: string,
  baselineCount: number,
  timeoutMs = 180000,
): Promise<{ messages: IdeRpcMessage[]; approvals: number }> {
  const deadline = Date.now() + timeoutMs;
  let lastSignature = '';
  let quietCount = 0;
  let messages: IdeRpcMessage[] = [];
  let approvals = 0;
  const seenApprovals = new Set<string>();
  while (Date.now() < deadline) {
    // info 审批自动放行（无待审批时零开销）
    approvals += await autoApprovePending(servePort, threadId, seenApprovals).catch(() => 0);
    const detail = await rpc<{ messages: IdeRpcMessage[] }>(servePort, 'threads:messages', [threadId]);
    const light = await rpc<{ threads: IdeThreadLightRow[] }>(servePort, 'threads:listLight', []);
    messages = detail.messages ?? [];
    const row = (light.threads ?? []).find((candidate) => candidate.id === threadId);
    const last = messages[messages.length - 1];
    // info 必要条件：助手已产出（非等待助手）且末条为 assistant 且超基线
    const turnProduced = row?.isAwaitingReply !== true && messages.length > baselineCount && last?.role === 'assistant';
    const signature = `${messages.length}:${String(last?.content ?? '').length}`;
    if (turnProduced && signature === lastSignature) {
      quietCount += 1;
      // info 连续 6 次采样（12s）签名不变 = 轮终态（容忍多步工具执行间隙）
      if (quietCount >= 6) return { messages, approvals };
    } else {
      quietCount = 0;
      lastSignature = signature;
    }
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
  return { messages, approvals };
}

/**
 * 发送一轮对话（带 in-flight 重试）。
 * 以主进程权威运行标志（chat:send 返回 chat-in-flight）为信号等待空闲——
 * 渲染层 isAwaitingReply 启发式与权威 isIdeChatRunning 可能不同步（多步工具轮收尾窗口），
 * 故发送侧必须容忍 in-flight 并重试至受理。
 */
async function sendTurn(servePort: number, threadId: string, text: string, timeoutMs = 120000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      await rpc(servePort, 'chat:send', [{ threadId, text }]);
      return;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      // info 上一轮未彻底结束：等待后重试（非 in-flight 错误直接上抛）
      if (message.includes('chat-in-flight')) {
        await new Promise((resolve) => setTimeout(resolve, 2500));
        continue;
      }
      throw error;
    }
  }
  throw new Error('chat:send 等待空闲超时（上一轮长时间未结束）');
}

/**
 * 从本轮消息抽取工具证据：
 * - calls：结构化 parts[].name（工具调用名）
 * - resultText：结构化 parts[].result（工具真实结果文本）+ tool 角色消息内容
 * - details：逐调用明细（name/args.path/result 前 300，定位用）
 *   —— 断言只认「工具结果」，不认「调用参数」（防参数里出现 scheme 串造成假阳性）
 */
function extractToolEvidence(messages: IdeRpcMessage[]): {
  calls: string[];
  resultText: string;
  details: Array<{ name: string; path?: string; resultHead?: string }>;
} {
  const calls: string[] = [];
  const resultParts: string[] = [];
  const details: Array<{ name: string; path?: string; resultHead?: string }> = [];
  for (const message of messages) {
    const raw = typeof message.content === 'string' ? message.content : JSON.stringify(message.content);
    if (message.role === 'tool') {
      resultParts.push(raw);
      continue;
    }
    if (message.role !== 'assistant') continue;
    try {
      const parsed = JSON.parse(raw) as {
        parts?: Array<{ type?: string; name?: string; args?: Record<string, unknown>; result?: string }>;
      };
      for (const part of parsed.parts ?? []) {
        if (part.type !== 'tool') continue;
        if (typeof part.name === 'string') calls.push(part.name);
        if (typeof part.result === 'string') resultParts.push(part.result);
        details.push({
          name: part.name ?? '?',
          path: typeof part.args?.path === 'string' ? part.args.path : undefined,
          resultHead: typeof part.result === 'string' ? part.result.slice(0, 300) : undefined,
        });
      }
    } catch {
      // info 非结构化：XML 标记回退（只取 tool 结果块）
      for (const match of raw.matchAll(/<tool_call\s+tool="([^"]+)"[\s\S]*?<tool_result[^>]*>([\s\S]*?)<\/tool_result>/g)) {
        calls.push(match[1]);
        resultParts.push(match[2]);
        details.push({ name: match[1], resultHead: match[2].slice(0, 300) });
      }
    }
  }
  return { calls, resultText: resultParts.join('\n'), details };
}

/** 实测用例定义 */
interface XdevCase {
  id: string;
  scheme: string;
  message: string;
  // info 硬断言：真实工具调用证据（toolName）必须全部命中
  requireToolCalls?: string[];
  // info 结果文本关键词（全部命中；来源 = 工具结果文本，不含调用参数）
  requireText?: string[];
  // info 结果文本关键词（任一命中即可；兼容正常结果与诚实错误两种真实形态）
  requireTextAny?: string[];
}

/** 主流程：拉起 start:debug:ide → fixture/Mock 播种 → IDE 线程逐 scheme 用例 → 结果矩阵
 * 收尾：无论成败都在 finally 结束本次拉起的调试实例（防残留占用调试端口/用户数据锁）。 */
async function main(): Promise<number> {
  const noLaunch = process.argv.includes('--no-launch');
  const launcher = new AppLauncher();
  try {
    if (!noLaunch) {
      // info 启动前预写 IDE 设置（模拟渲染层注册路径）：MCP e2e server 写入 mcp.ideServers
      // （onion 读设置存储，内存注册对其不可见）+ 显式开启 agent.xdevTools
      const userDataDir = path.resolve(process.cwd(), 'node_modules/.cache/yuna-debug-userdata-ide');
      fs.mkdirSync(userDataDir, { recursive: true });
      const settingsPath = path.join(userDataDir, 'ide-yuna-settings.json');
      // info electron-store 数据挂在 StoreStorageKey.IdeYunaSettingsStore 键下（与渲染层写入同层级）
      let filePayload: Record<string, unknown> = {};
      try {
        filePayload = JSON.parse(fs.readFileSync(settingsPath, 'utf-8')) as Record<string, unknown>;
      } catch {
        // 首次运行无设置文件
      }
      const storeKey = 'IDE_YUNA_SETTINGS_STORE';
      const settings = (filePayload[storeKey] ?? {}) as { agent?: Record<string, unknown>; mcp?: Record<string, unknown> };
      settings.agent = { ...(settings.agent ?? {}), xdevTools: true };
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
          },
        ],
      };
      filePayload[storeKey] = settings;
      fs.writeFileSync(settingsPath, JSON.stringify(filePayload, null, 2), 'utf-8');
      console.log(`[xdev-l2] 已预写 IDE 设置（mcp.ideServers 含 ide.e2e）；路径 ${settingsPath}`);
      // info IDE 启动模式（Sir 指定 start:debug:ide）：仅启动 IDE 窗口（YUNA_DEBUG_STARTUP=ide，CDP 9223）
      await launcher.startDebugIde();
    }
    // info 就绪探测：IDE 会话写 ready-ide.json（与主窗口会话 ready.json 并行互不覆盖）
    const ready = await launcher.waitReady(420000);
    console.log(`[xdev-l2] IDE 实例就绪 servePort=${ready.servePort} cdpPort=${ready.cdpPort} pid=${ready.pid}`);
    return await runSuite(ready.servePort);
  } finally {
    // info 收尾：结束本次拉起的实例树（no-launch 模式不碰外部实例）
    if (!noLaunch) {
      console.log('[xdev-l2] 收尾：结束本次调试实例 ...');
      try {
        await launcher.stop();
      } catch {
        // 收尾失败不改变用例结论
      }
    }
  }
}

/** 用例执行主流程（独立成函数以便 finally 收尾） */
async function runSuite(servePort: number): Promise<number> {

  // info fixture 服务 + Mock provider 播种（真实模型由账户配置解析）
  await startFixtureServer();
  await seedMockProvider(servePort, 'http://127.0.0.1:0');

  // info IDE agent 线程（主进程权威创建）
  const created = await rpc<{ id: string }>(servePort, 'threads:create', []);
  const threadId = created.id;
  console.log(`[xdev-l2] IDE 线程 ${threadId}`);

  // info 注册并连接 e2e MCP server（真实 stdio 协议；供 mcp:// 正常读取 + 写类设备审批闭环）
  try {
    const mcpFixture = path.resolve(process.cwd(), 'scripts/e2e-browser/fixtures/xdevMcpServer.mjs');
    const connectRes = await fetch(`http://127.0.0.1:${servePort}/api/ide/mcp/rpc`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        action: 'connect',
        args: [
          'ide.e2e',
          {
            id: 'ide.e2e',
            name: 'e2e',
            transport: 'stdio',
            command: process.execPath,
            args: [mcpFixture],
            enabled: true,
          },
        ],
      }),
    });
    const connectJson = (await connectRes.json()) as { ok?: boolean; error?: string; data?: { ok?: boolean; error?: string } };
    // info nodeServer 直接返回 handler 结果（无 data 包装）；兼容两种形状
    const connected = connectJson.ok === true || connectJson.data?.ok === true;
    if (connected) {
      console.log('[xdev-l2] MCP e2e server 已连接（tools: echo/write_note, resource: demo://note）');
    } else {
      const errorText = connectJson.error ?? connectJson.data?.error ?? 'unknown';
      console.log(`[xdev-l2] MCP e2e server 连接失败：${errorText}（mcp 正常路径用例将失败）`);
    }
  } catch (error) {
    console.log(`[xdev-l2] MCP e2e server 连接异常：${error instanceof Error ? error.message : String(error)}`);
  }

  // info 预置 artifact 产物文件（artifact:// 二期场景：真实文件读取链路；结束后清理）
  const artifactDir = path.resolve(process.cwd(), '.yuna', 'shell-output');
  const artifactFile = path.join(artifactDir, '1.shell.log');
  let artifactPreseeded = false;
  try {
    fs.mkdirSync(artifactDir, { recursive: true });
    if (!fs.existsSync(artifactFile)) {
      fs.writeFileSync(artifactFile, '# artifact e2e 产物\nartifact-body-line\n', 'utf-8');
      artifactPreseeded = true;
    }
  } catch {
    // 预置失败：artifact 用例将走未命中诊断路径（仍可验证诚实错误）
  }

  // info 预置冲突文件（conflict:// 场景：:conflicts 扫描 + splice 写；结束后清理）
  const conflictFile = path.resolve(process.cwd(), '.yuna', 'e2e-conflict.txt');
  let conflictPreseeded = false;
  try {
    fs.mkdirSync(path.dirname(conflictFile), { recursive: true });
    fs.writeFileSync(
      conflictFile,
      ['line-before', '<<<<<<< HEAD', 'ours-line', '=======', 'theirs-line', '>>>>>>> feature', 'line-after', ''].join('\n'),
      'utf-8',
    );
    conflictPreseeded = true;
  } catch {
    // 预置失败：conflict 用例走诚实错误路径
  }

  // info 首期 10 scheme 用例（每 scheme ≥1 条真实模型驱动链路 + 同轮闭环）
  // info 断言口径：工具调用名（真实调用）+ 工具结果文本关键词（结果证据，非调用参数）
  const cases: XdevCase[] = [
    {
      id: 'xd-listing',
      scheme: 'xd://',
      message: '调用 read 工具读取路径 xd://，然后告诉我挂载了哪些设备名。必须真实调用 read 工具，不要凭记忆回答。',
      requireToolCalls: ['read'],
      requireTextAny: ['mounted tool devices', 'xd://'],
    },
    {
      id: 'xd-docs-and-dispatch',
      scheme: 'xd://',
      message:
        '分两步真实调用工具：① 用 read 工具读 xd:// 获取设备清单；② 用 write 工具执行其中一个设备（path 为 xd://<设备名>，content 为该设备的 JSON 参数，参数说明先用 read 读 xd://<设备名> 获取）。两步都要真实调用，完成后回复 DONE。',
      requireToolCalls: ['read', 'write'],
    },
    {
      id: 'skill-read',
      scheme: 'skill://',
      message:
        '真实调用 read 工具读取 skill://alpha。无论成功或报错，把工具返回的原文告诉我；不要跳过调用。',
      requireToolCalls: ['read'],
      requireTextAny: ['Unknown skill', 'SKILL.md', 'skill://'],
    },
    {
      id: 'mcp-resource',
      scheme: 'mcp://',
      message:
        '真实调用 read 工具读取 mcp://demo://resource 这个地址。无论返回资源内容还是错误，把工具返回的原文告诉我；不要跳过调用。',
      requireToolCalls: ['read'],
      requireTextAny: ['No MCP server has resource', 'No MCP provider', 'mcp://'],
    },
    {
      id: 'memory-read',
      scheme: 'memory://',
      message: '真实调用 read 工具读取 memory://root（记忆摘要）。无论成功或报错，把工具返回原文告诉我。',
      requireToolCalls: ['read'],
      requireTextAny: ['Memory file not found', '记忆根', 'memory'],
    },
    {
      id: 'rule-read',
      scheme: 'rule://',
      message:
        '真实调用 read 工具读取 rule://naming。若报未知规则也要真实调用过，并把工具返回原文告诉我。',
      requireToolCalls: ['read'],
      requireTextAny: ['Unknown rule', 'rule://'],
    },
    {
      id: 'history-read',
      scheme: 'history://',
      message: '真实调用 read 工具读取 history://（会话历史索引），把索引原文概要告诉我。',
      requireToolCalls: ['read'],
      requireTextAny: ['会话历史索引', 'history://'],
    },
    {
      id: 'agent-read',
      scheme: 'agent://',
      message: '真实调用 read 工具读取 agent://（子代理任务索引），把结果原文告诉我；空索引也照实说。',
      requireToolCalls: ['read'],
      requireTextAny: ['子代理任务索引', 'agent://'],
    },
    {
      id: 'proc-read',
      scheme: 'proc://',
      message: '真实调用 read 工具读取 proc://（后台任务列表），把结果原文告诉我；空列表也照实说。',
      requireToolCalls: ['read'],
      requireTextAny: ['后台任务', 'proc://'],
    },
    {
      id: 'local-write-readback',
      scheme: 'local://',
      message:
        '真实调用两次工具：① write 工具写 local://plan.md，content 为 "# L2 计划"；② read 工具读回 local://plan.md。两次都要真实调用，最后回复读回的文件第一行。',
      requireToolCalls: ['write', 'read'],
      requireText: ['L2'],
    },
    {
      id: 'attachment-read',
      scheme: 'attachment://',
      message:
        '真实调用 read 工具读取 attachment://1。无论返回附件信息还是错误，把工具返回原文告诉我；不要跳过调用。',
      requireToolCalls: ['read'],
      requireTextAny: ['Could not resolve image attachment', 'image attachment stored at', 'attachment://'],
    },
    {
      id: 'mcp-resource-normal',
      scheme: 'mcp://',
      message:
        '真实调用 read 工具读取 mcp://demo://note，把工具返回的原文告诉我（应包含资源正文）。',
      requireToolCalls: ['read'],
      requireText: ['MCP demo resource body'],
    },
    {
      id: 'mcp-tool-device-approval',
      scheme: 'xd://',
      message:
        '真实调用三个步骤：① read xd:// 列出设备；② read xd://mcp__e2e__echo 读取该设备文档；③ write 工具执行它：path 必须是 xd://mcp__e2e__echo（精确此名，不要选其他设备），content 为 {"text":"ping"}。最后回复设备返回的原文。',
      requireToolCalls: ['read', 'write'],
      requireText: ['echo:ping'],
    },
    {
      id: 'artifact-read',
      scheme: 'artifact://',
      message:
        '真实调用 read 工具读取 artifact://1，把工具返回的原文告诉我；若提示不存在也照实说。',
      requireToolCalls: ['read'],
      requireTextAny: ['artifact e2e 产物', 'Artifact 1 not found', 'No artifacts directory'],
    },
    {
      id: 'ide-docs-listing',
      scheme: 'ide://',
      message: '真实调用 read 工具读取 ide://，把内置文档清单的原文概要告诉我；不要跳过调用。',
      requireToolCalls: ['read'],
      requireTextAny: ['IDE 内置文档', 'Unknown builtin doc', 'ide://'],
    },
    {
      id: 'ide-doc-read',
      scheme: 'ide://',
      message:
        '真实调用 read 工具读取 ide://__e2e_missing__。无论返回文档正文还是未知文档错误，把工具返回原文告诉我；不要跳过调用。',
      requireToolCalls: ['read'],
      requireTextAny: ['Unknown builtin doc', 'IDE 内置文档', 'ide://'],
    },
    {
      id: 'ssh-host-index',
      scheme: 'ssh://',
      message:
        '真实调用 read 工具读取 ssh://，把已配置 SSH Profile 索引的原文告诉我；若提示未配置也照实说。不要跳过调用。',
      requireToolCalls: ['read'],
      requireTextAny: ['SSH hosts', 'Unknown SSH profile', 'ssh://'],
    },
    {
      id: 'same-turn-closure',
      scheme: 'xd://',
      message:
        '在同一轮内连续真实调用：read xd:// → write xd://<任意设备>（参数按其文档）。两步必须本轮完成，最后回复 SAME-TURN-OK。',
      requireToolCalls: ['read', 'write'],
    },
    {
      id: 'cfg-read-tree',
      scheme: 'cfg://',
      message: '真实调用 read 工具读取 cfg://（设置树），把工具返回原文概要告诉我；不要跳过调用。',
      requireToolCalls: ['read'],
      requireTextAny: ['cfg://', 'agent.xdevTools', 'settings'],
    },
    {
      id: 'cfg-read-key',
      scheme: 'cfg://',
      message:
        '真实调用 read 工具读取 cfg://agent/xdevTools，把工具返回原文（value/type/default/source）告诉我；不要跳过调用。',
      requireToolCalls: ['read'],
      requireTextAny: ['agent.xdevTools', 'value', 'default'],
    },
    {
      id: 'cfg-write-session',
      scheme: 'cfg://',
      message:
        '真实调用 write 工具：path 为 cfg://agent/xdevTools，content 为 false（session-only 写，需用户审批）。把工具返回原文告诉我。',
      requireToolCalls: ['write'],
      requireTextAny: ['agent.xdevTools', 'session', 'Set'],
    },
    {
      id: 'cfg-write-save',
      scheme: 'cfg://',
      message:
        '真实调用 write 工具：path 为 cfg://agent/xdevTools/save，content 为 true（持久化写）。把工具返回原文告诉我。',
      requireToolCalls: ['write'],
      requireTextAny: ['agent.xdevTools', 'Saved', 'global'],
    },
    {
      id: 'conflict-index',
      scheme: 'conflict://',
      message:
        '真实调用 read 工具读取 .yuna/e2e-conflict.txt:conflicts（冲突紧凑索引），把工具返回原文告诉我；不要跳过调用。',
      requireToolCalls: ['read'],
      requireTextAny: ['unresolved conflict', '#1', 'L2-6'],
    },
    {
      id: 'conflict-read-block',
      scheme: 'conflict://',
      message:
        '真实调用 read 工具读取 conflict://1（整块含标记），把工具返回原文告诉我；若提示未登记也照实说。',
      requireToolCalls: ['read'],
      requireTextAny: ['<<<<<<< HEAD', '>>>>>>> feature', 'not found'],
    },
    {
      id: 'conflict-read-side',
      scheme: 'conflict://',
      message: '真实调用 read 工具读取 conflict://1/ours（单侧正文），把工具返回原文告诉我。',
      requireToolCalls: ['read'],
      requireTextAny: ['ours-line', 'not found', 'no base'],
    },
    {
      id: 'conflict-write',
      scheme: 'conflict://',
      message:
        '真实调用 write 工具：path 为 conflict://1，content 为 @ours（选取 ours 侧解析冲突）。把工具返回原文告诉我。',
      requireToolCalls: ['write'],
      requireTextAny: ['Resolved conflict', '#1', 'not found'],
    },
  ];

  // info 用例过滤（调试期快速迭代）：XDEV_L2_CASES=xd-listing,skill-read 仅跑指定用例
  const caseFilter = process.env.XDEV_L2_CASES
    ? new Set(process.env.XDEV_L2_CASES.split(',').map((s) => s.trim()))
    : null;
  const selectedCases = caseFilter ? cases.filter((kase) => caseFilter.has(kase.id)) : cases;

  // info 逐用例执行 + 证据收集
  const results: Array<{
    id: string;
    scheme: string;
    pass: boolean;
    evidence: string;
    /** 本轮工具调用明细（定位用；name + args.path + result 前 300） */
    callDetails?: Array<{ name: string; path?: string; resultHead?: string }>;
  }> = [];
  for (const kase of selectedCases) {
    process.stdout.write(`[xdev-l2] ${kase.id} (${kase.scheme}) ... `);
    let lastResult: { id: string; scheme: string; pass: boolean; evidence: string; callDetails?: Array<{ name: string; path?: string; resultHead?: string }> } | null = null;
    // info 最多两轮：首轮缺工具调用（模型跳过）时第二轮加强制指令重试（模型行为波动容错）
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const message =
        attempt === 0
          ? kase.message
          : `【硬性要求】必须真实调用工具，不得跳过、不得凭记忆回答。${kase.message}`;
      const baseline = (await rpc<{ messages: IdeRpcMessage[] }>(servePort, 'threads:messages', [threadId])).messages.length;
      try {
        await sendTurn(servePort, threadId, message);
        const { messages, approvals } = await waitTurnDone(servePort, threadId, baseline);
        const { calls, resultText, details } = extractToolEvidence(messages.slice(baseline));
        // info 断言一：真实工具调用证据（本轮结构化 tool_call 名）
        const missingCalls = (kase.requireToolCalls ?? []).filter((name) => !calls.includes(name));
        // info 断言二：工具结果文本关键词（全部命中）
        const missingText = (kase.requireText ?? []).filter((keyword) => !resultText.includes(keyword));
        // info 断言三：任一命中即可（正常结果或诚实错误）
        const anyOk =
          !kase.requireTextAny ||
          kase.requireTextAny.length === 0 ||
          kase.requireTextAny.some((keyword) => resultText.includes(keyword));
        const pass = missingCalls.length === 0 && missingText.length === 0 && anyOk;
        const evidence = pass
          ? `tool_calls=[${calls.join(',')}] approvals=${approvals}`
          : `missingCalls=[${missingCalls.join(',')}] missingText=[${missingText.join(',')}] anyOk=${anyOk} approvals=${approvals} calls=[${calls.join(',')}] resultTail=${resultText.slice(-320)}`;
        lastResult = { id: kase.id, scheme: kase.scheme, pass, evidence, callDetails: details };
        if (pass) break;
        // info 失败→重试（仅当缺工具调用；结果文本类失败不需重试）
      } catch (error) {
        const message2 = error instanceof Error ? error.message : String(error);
        lastResult = { id: kase.id, scheme: kase.scheme, pass: false, evidence: `执行异常: ${message2}` };
      }
    }
    results.push(lastResult ?? { id: kase.id, scheme: kase.scheme, pass: false, evidence: '未执行' });
    const last = results[results.length - 1];
    console.log(last.pass ? 'PASS' : `FAIL — ${last.evidence.slice(0, 240)}`);
  }

  // info 报告
  const passed = results.filter((r) => r.pass).length;
  const report = {
    generatedAt: new Date().toISOString(),
    startup: 'start:debug:ide',
    threadId,
    total: results.length,
    passed,
    failed: results.length - passed,
    results,
  };
  const reportDir = path.resolve(process.cwd(), 'node_modules/.cache/yuna-xdev-l2');
  fs.mkdirSync(reportDir, { recursive: true });
  const reportPath = path.join(reportDir, `ide-report-${Date.now()}.json`);
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2), 'utf8');
  console.log('\n[xdev-l2] 结果矩阵（IDE agent 真实链路）：');
  for (const r of results) {
    console.log(`  ${r.pass ? 'PASS' : 'FAIL'}  ${r.scheme.padEnd(12)} ${r.id}`);
  }
  console.log(`\n[xdev-l2] ${passed}/${results.length} 通过；报告：${reportPath}`);
  // info 清理本次预置的 artifact 产物（不污染工作区）
  if (artifactPreseeded) {
    try {
      fs.rmSync(artifactFile, { force: true });
    } catch {
      // 清理失败不改变结论
    }
  }
  if (conflictPreseeded) {
    try {
      fs.rmSync(conflictFile, { force: true });
    } catch {
      // 清理失败不改变结论
    }
  }
  return passed === results.length ? 0 : 1;
}

main()
  .then((code) => process.exit(code))
  .catch((error) => {
    console.error('[xdev-l2] 执行失败:', error);
    process.exit(1);
  });
