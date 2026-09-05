/**
 * ideChatService — IDE 内置 agent 对话服务。
 *
 * 模型经 IDE 设置（ide-async-settings）解析后由 aiRuntime core 的
 * createLanguageModel 创建；流式循环复用共享 adaptChatStream，
 * 汇总经 collectStreamResult 收集工具调用记录；事件按 asyncWinId
 * 推送到宿主 IDE 窗口渲染层（ide-chat:event 通道）。
 */

import Store from 'electron-store';
import { app } from 'electron';
import path from 'node:path';
import fs from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { generateText, jsonSchema, streamText, stepCountIs, type ModelMessage, type ToolSet, type UserContent } from 'ai';
import { z } from 'zod';
import type { StreamTextResult } from 'ai';
import { StoreStorageKey } from '../../../../consts';
import { aiLogger } from '../../../logger';
import { createLanguageModel } from '../../core/modelFactory';
import { collectStreamResult } from '../../core/streamCollector';
import { extractStepUsage } from '../../core/usageObserver';
import {
  adaptChatStream,
  type TextAccumulator,
} from '../../core/chatStreamAdapter';
import {
  createWebSearchToolEntry,
  createWebFetchToolEntry,
} from '../../core/tools/builtins/WebSearchTool';
import { buildToolName } from '../../core/tools/mcp/mcpTools';
import { resolveAssistantMcpTools } from '../../core/tools/mcp/resolveAssistantMcpTools';
import { McpClientRuntime } from '../../mcp/McpClientRuntime';
import { mcpResultToTextSummary } from '../../core/tools/mcp/utils';
import { tool as aiTool } from 'ai';
import type { AIAssistantRuntimeConfig } from '../../core/types';
import {
  appendMemoryNotes,
  MEMORY_ENTRYPOINT_NAME,
  MEMORY_DIR,
  readMemoryEntrypoint,
  readMemoryTopicFile,
} from '../memory/memdir';
import { lspService } from '../lsp/LspService';
import { buildPluginRuntimeState } from '../plugins/PluginManagerService';
import {
  buildPendingPatchesForThread,
  registerSnapshotBeforeWrite,
} from './agentSnapshotService';
import { ensureFreshIdeProviderToken } from './providerTokenRefreshService';
import {
  getAsyncWindowById,
  resolveAsyncWindowHostId,
} from '../../../routerWin/ide/asyncAppWindow';

/** IDE 渲染层聊天事件推送通道（webContents.send） */
export const IDE_CHAT_EVENT_CHANNEL = 'ide-chat:event';

/** 工具循环最大步数（防止无限工具循环） */
const IDE_AGENT_MAX_STEPS = 10;

/** 历史上下文字符预算（约 30k token，从最新往回保留） */
const HISTORY_CHAR_BUDGET = 120_000;

/** 历史截断时最少保留的最近消息条数 */
const HISTORY_MIN_KEEP = 10;

/** 按字符预算从最新往回截断历史（防长对话上下文溢出；始终保留最近 10 条） */
function trimHistoryByBudget(history: IdeChatHistoryItem[]): IdeChatHistoryItem[] {
  let total = 0;
  let cutIndex = 0;
  for (let i = history.length - 1; i >= 0; i -= 1) {
    total += history[i].content.length;
    if (total > HISTORY_CHAR_BUDGET && history.length - i >= HISTORY_MIN_KEEP) {
      cutIndex = i + 1;
      break;
    }
  }
  return cutIndex > 0 ? history.slice(cutIndex) : history;
}

/** 工具结果回显截断长度（对齐渲染层 tool_result 展示截断） */
const TOOL_RESULT_DISPLAY_LIMIT = 3000;

/** IDE 设置快照中 LLM Provider 形状（与渲染层 UserLlmProvider 对齐） */
interface IdeLlmProviderSnapshot {
  id: string;
  displayName?: string;
  paradigm?: string;
  apiKey?: string;
  baseURL?: string;
}

/** IDE 设置快照中模型条目形状（与渲染层 UserModelEntry 对齐） */
interface IdeModelEntrySnapshot {
  id: string;
  providerId: string;
  displayName?: string;
  requestName?: string;
  maxOutputTokens?: number;
}

/** IDE 设置快照中模型配置段形状 */
interface IdeModelSettingsSnapshot {
  defaultModel?: string;
  models?: {
    providers?: IdeLlmProviderSnapshot[];
    entries?: IdeModelEntrySnapshot[];
  };
}

/** IDE 设置 electron-store（与 settingsRpc 同一存储文件） */
const ideSettingsStore = new Store<Record<string, unknown>>({
  name: 'ide-async-settings',
});

/** Token 用量事件存储（用量统计面板数据源） */
const ideUsageStore = new Store<Record<string, unknown>>({
  name: 'ide-async-usage',
});

/** 用量事件保留上限（超出淘汰最旧） */
const MAX_USAGE_EVENTS = 500;

/** Token 用量事件（形状对齐渲染端 UsageStatsTokenEvent） */
export interface IdeUsageEvent {
  at: number;
  modelId: string;
  input?: number;
  output?: number;
  cacheRead?: number;
}

/** 读取全部 Token 用量事件（按时间升序） */
export function readIdeUsageEvents(): IdeUsageEvent[] {
  const raw = ideUsageStore.get(StoreStorageKey.IdeAsyncUsageStore) as
    | { tokenEvents?: unknown[] }
    | undefined;
  return Array.isArray(raw?.tokenEvents)
    ? raw.tokenEvents.filter(
        (e): e is IdeUsageEvent =>
          Boolean(e) && typeof (e as IdeUsageEvent).at === 'number',
      )
    : [];
}

/** 读取用量统计开关设置（settings.usageStats） */
export function readIdeUsageStatsSetting(): {
  enabled: boolean;
  dataDir: string;
} {
  const snapshot = ideSettingsStore.get(
    StoreStorageKey.IdeAsyncSettingsStore,
  ) as { usageStats?: { enabled?: unknown; dataDir?: unknown } } | undefined;
  const usage = snapshot?.usageStats;
  return {
    enabled: usage?.enabled === true,
    dataDir: typeof usage?.dataDir === 'string' ? usage.dataDir : '',
  };
}

/** 追加一条 Token 用量事件（超额淘汰最旧） */
function recordUsageEvent(event: IdeUsageEvent): void {
  const events = readIdeUsageEvents();
  events.push(event);
  ideUsageStore.set(StoreStorageKey.IdeAsyncUsageStore, {
    tokenEvents: events.slice(-MAX_USAGE_EVENTS),
  });
}

/** 构建当前工作区的 agent 工具集（web 搜索/抓取 + 工作区记忆读取 + 文件写入 + MCP 授权工具） */
export async function buildIdeToolSet(
  workspaceRoot?: string,
  threadId?: string,
): Promise<ToolSet> {
  const set: Record<string, unknown> = {
    [createWebSearchToolEntry().name]: createWebSearchToolEntry().tool,
    [createWebFetchToolEntry().name]: createWebFetchToolEntry().tool,
  };
  // info 工作区记忆读取工具：模型按索引文件名读取记忆正文（无工作区时不注册）
  if (workspaceRoot) {
    set['memory_read'] = aiTool({
      description:
        'Read the full content of a workspace memory note by its filename ' +
        '(as listed in the memory index). Use it to recall previously stored project knowledge.',
      inputSchema: z.object({
        filename: z.string().min(1).describe('Memory note filename from the memory index'),
      }),
      execute: async (input: { filename: string }): Promise<string> => {
        const content = await readMemoryTopicFile(workspaceRoot, input.filename);
        return content ?? `(memory note not found: ${input.filename})`;
      },
    });
    // info LSP 诊断工具：agent 写码后自查 TypeScript 编译错误（语法 + 语义）
    set['lsp_diagnostics'] = aiTool({
      description:
        'Get TypeScript/JavaScript diagnostics (syntax + semantic errors) for a workspace file. ' +
        'Use it after editing code to verify there are no compile errors.',
      inputSchema: z.object({
        relPath: z
          .string()
          .min(1)
          .describe('Workspace-relative file path to check, e.g. "src/utils/index.ts"'),
      }),
      execute: async (input: { relPath: string }): Promise<string> => {
        try {
          const diagnostics = await lspService.diagnostics(workspaceRoot, input.relPath);
          if (diagnostics.length === 0) {
            return 'No diagnostics. The file passes TypeScript syntax and semantic checks.';
          }
          return diagnostics
            .map(
              (d) =>
                `${input.relPath}:${d.line}:${d.character} - ${d.severity} TS${d.code ?? ''}: ${d.message}`,
            )
            .join('\n');
        } catch (err) {
          return `lsp diagnostics unavailable: ${err instanceof Error ? err.message : String(err)}`;
        }
      },
    });
    // info 文件写入工具：写入前登记快照（供渲染层审阅卡应用/回滚）；仅工作区内路径
    if (threadId) {
      set['write_file'] = aiTool({
        description:
          'Create or overwrite a file in the workspace with the given content. ' +
          'The change is staged for user review and can be reverted afterwards. ' +
          'Use workspace-relative paths (e.g. "src/utils/index.ts").',
        inputSchema: z.object({
          relPath: z
            .string()
            .min(1)
            .describe('Workspace-relative file path to write, e.g. "src/utils/index.ts"'),
          content: z.string().describe('Full file content to write (UTF-8 text)'),
        }),
        execute: async (input: { relPath: string; content: string }): Promise<string> => {
          const normalized = input.relPath.replace(/\\/g, '/');
          const abs = path.resolve(workspaceRoot, normalized);
          const rootAbs = path.resolve(workspaceRoot);
          if (abs !== rootAbs && !abs.startsWith(rootAbs + path.sep)) {
            return `error: path is outside the workspace (${normalized})`;
          }
          // info 写入前快照登记（首写为准；失败不阻塞写入但记录告警）
          const reg = await registerSnapshotBeforeWrite(threadId, normalized);
          if (!reg.ok) {
            aiLogger.warn(`[ide-agent] 快照登记失败: ${normalized}, ${reg.error}`);
          }
          try {
            await fs.mkdir(path.dirname(abs), { recursive: true });
            await fs.writeFile(abs, input.content, 'utf-8');
          } catch (err) {
            return `error: ${err instanceof Error ? err.message : String(err)}`;
          }
          // info 写入后同步 LSP 内存文档（诊断即时可用）
          try {
            await lspService.syncDocument(rootAbs, normalized, input.content);
          } catch {
            /* LSP 未就绪时静默 */
          }
          return `ok: wrote ${normalized} (${input.content.length} chars)`;
        },
      });
    }
  }
  // info MCP 工具注入：接入宿主已配置且活跃的 server 工具（auto 模式）
  // info IDE 对话循环无审批 UI，仅注入宿主 autoApproveTools 显式授权的工具以保留安全语义
  try {
    const { servers, tools } = await resolveAssistantMcpTools({
      mcpServerIds: [],
      mcpMode: 'auto',
    });
    const serverById = new Map(servers.map((s) => [s.id, s]));
    for (const mcpTool of tools) {
      const server = serverById.get(mcpTool.serverId);
      if (!server) continue;
      if (!(server.autoApproveTools ?? []).includes(mcpTool.name)) continue;
      set[buildToolName(server.name, mcpTool.name)] = aiTool({
        description: mcpTool.description || mcpTool.name,
        inputSchema: jsonSchema(mcpTool.inputSchema),
        execute: async (input) => {
          const result = await McpClientRuntime.callTool(
            server.id,
            mcpTool.name,
            input,
          );
          if (result.isError) {
            const errorTexts = result.content
              .filter((c) => c.type === 'text')
              .map((c) => (c as { text: string }).text);
            throw new Error(
              errorTexts.join('\n') || `MCP 工具 "${mcpTool.name}" 调用失败`,
            );
          }
          return mcpResultToTextSummary(result);
        },
      });
    }
  } catch (err) {
    aiLogger.warn(
      `[ide-agent] MCP 工具注入失败: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
  return set as ToolSet;
}

/** IDE 内置 agent 基础系统提示词 */
const IDE_AGENT_SYSTEM_PROMPT = [
  '你是集成在 IDE 中的智能助手，负责协助用户完成编码、调试与信息检索任务。',
  '回答使用中文，保持简洁、结构化，代码块标注语言。',
  '需要实时信息时优先调用 web__search，再按需用 web__fetch 阅读具体页面；',
  '工具结果仅作参考，最终回答需自行归纳，不要原样粘贴大段工具输出。',
  '无法确定的信息要明确说明，禁止编造。',
].join('\n');

/** 构建含工作区记忆索引与计划执行上下文的系统提示词 */
async function buildIdeSystemPrompt(
  workspaceRoot?: string,
  planExecute?: IdePlanExecutePayload,
): Promise<string> {
  const sections: string[] = [IDE_AGENT_SYSTEM_PROMPT];
  // info 计划执行模式：注入计划全文（渲染端 inlineMarkdown 恒为最新计划内容）
  if (planExecute?.inlineMarkdown?.trim()) {
    const title = planExecute.planTitle?.trim() || '执行计划';
    sections.push(
      `【当前执行计划：${title}】\n` +
        '请严格按以下计划逐步执行，每完成一步汇报进度；计划与实际情况冲突时先说明再调整：\n' +
        planExecute.inlineMarkdown,
    );
  }
  if (workspaceRoot) {
    const index = await readMemoryEntrypoint(workspaceRoot);
    if (index && index.trim().length > 0) {
      sections.push(
        `以下是本工作区的历史记忆索引（${MEMORY_DIR}/${MEMORY_ENTRYPOINT_NAME}），` +
          '需要细节时可用 memory_read 工具按文件名读取正文：\n' +
          index,
      );
    }
  }
  // info 插件贡献注入：启用插件的 skills 索引 + commands 清单（无启用插件时不注入）
  try {
    const runtime = await buildPluginRuntimeState();
    const skillLines = runtime.skills
      .map(
        (s) =>
          `- ${String(s.slug)}（来自插件 ${String(s.pluginSourceName)}）：` +
          `${String(s.pluginSourceRelPath)}`,
      );
    const commandLines = runtime.commands
      .map(
        (c) =>
          `- ${String(c.slash)}：${String(c.description || c.name)}`,
      );
    if (skillLines.length > 0) {
      sections.push(
        '【已启用插件的技能索引】\n' +
          '技能正文位于插件根目录对应相对路径，需要时可读取该文件获取完整说明：\n' +
          skillLines.join('\n'),
      );
    }
    if (commandLines.length > 0) {
      sections.push(
        '【已启用插件的命令】\n' +
          '用户消息以这些 slash 开头时，视为触发对应插件命令，请按命令语义执行：\n' +
          commandLines.join('\n'),
      );
    }
  } catch (err) {
    aiLogger.warn(
      `[ide-agent] 插件贡献注入失败: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
  return sections.join('\n\n');
}

/** 附件存储目录（userData/async-attachments，供 composer 附件落盘与 agent 读图共用） */
export const getAttachmentDir = (): string =>
  path.join(app.getPath('userData'), 'async-attachments');

/** 附件虚拟路径前缀（渲染层 relPath 约定，与 plan 虚拟路径同款模式） */
export const ATTACHMENT_RELPATH_PREFIX = '.async/attachments/';

/** 对话历史条目（content 为可见文本；parts 可选承载渲染层结构化消息） */
export interface IdeChatHistoryItem {
  role: 'user' | 'assistant';
  content: string;
  parts?: unknown[];
}

/** 渲染层结构化 part 的最小读取形状（宽松承载） */
interface IdeRefPart {
  kind?: unknown;
  relPath?: unknown;
}

/** 读取附件图片为 dataURL（虚拟路径越界/文件缺失返回 null） */
async function readAttachmentDataUrl(relPath: string): Promise<string | null> {
  if (!relPath.startsWith(ATTACHMENT_RELPATH_PREFIX)) {
    return null;
  }
  try {
    const target = path.join(getAttachmentDir(), path.basename(relPath));
    const buf = await fs.readFile(target);
    const ext = path.extname(target).slice(1).toLowerCase();
    const mime =
      ext === 'jpg'
        ? 'image/jpeg'
        : ['png', 'webp', 'gif'].includes(ext)
          ? `image/${ext}`
          : 'application/octet-stream';
    return `data:${mime};base64,${buf.toString('base64')}`;
  } catch {
    return null;
  }
}

/** 历史条目转 ModelMessage：user 消息含图片引用时构建多模态 content，其余纯文本 */
async function buildModelMessage(item: IdeChatHistoryItem): Promise<ModelMessage> {
  if (item.role !== 'user' || !Array.isArray(item.parts) || item.parts.length === 0) {
    return { role: item.role, content: item.content };
  }
  const imageRefs: string[] = [];
  const notes: string[] = [];
  for (const part of item.parts) {
    const p = part as IdeRefPart;
    if (p && p.kind === 'image_ref' && typeof p.relPath === 'string') {
      imageRefs.push(p.relPath);
    } else if (p && p.kind === 'file_ref' && typeof p.relPath === 'string') {
      notes.push(`[附件文件: ${p.relPath}]`);
    }
  }
  if (imageRefs.length === 0 && notes.length === 0) {
    return { role: 'user', content: item.content };
  }
  const sections: UserContent = [{ type: 'text', text: item.content }];
  for (const note of notes) {
    sections.push({ type: 'text', text: note });
  }
  for (const ref of imageRefs) {
    const dataUrl = await readAttachmentDataUrl(ref);
    if (dataUrl) {
      sections.push({ type: 'image', image: dataUrl });
    } else {
      sections.push({ type: 'text', text: `[图片读取失败: ${ref}]` });
    }
  }
  return { role: 'user', content: sections };
}

/** 模型运行时配置解析结果 */
type IdeModelResolution =
  | { ok: true; config: AIAssistantRuntimeConfig; maxOutputTokens?: number }
  | { ok: false; error: string };

/** 从 IDE 设置解析指定模型（未指定时回退默认模型）的运行时配置 */
export function resolveIdeModelRuntimeConfig(
  modelId?: string,
): IdeModelResolution {
  const snapshot = ideSettingsStore.get(
    StoreStorageKey.IdeAsyncSettingsStore,
  ) as IdeModelSettingsSnapshot | undefined;
  const entries = snapshot?.models?.entries ?? [];
  const providers = snapshot?.models?.providers ?? [];

  // info 按显式 modelId → 默认模型 → 首个条目的顺序解析
  const entry =
    entries.find((e) => e.id === modelId?.trim()) ??
    entries.find((e) => e.id === snapshot?.defaultModel?.trim()) ??
    entries[0];
  if (!entry) {
    return { ok: false, error: 'IDE 设置中尚未配置任何模型' };
  }
  const provider = providers.find((p) => p.id === entry.providerId);
  if (!provider) {
    return { ok: false, error: `模型「${entry.displayName || entry.id}」缺少 Provider 配置` };
  }
  const apiKey = typeof provider.apiKey === 'string' ? provider.apiKey.trim() : '';
  if (!apiKey) {
    return { ok: false, error: `Provider「${provider.displayName || provider.id}」未配置 API Key` };
  }
  const requestName = (entry.requestName ?? '').trim();
  if (!requestName) {
    return { ok: false, error: `模型「${entry.displayName || entry.id}」未配置请求名称` };
  }

  // info 渲染层范式 → aiRuntime API 协议映射
  const apiProtocol =
    provider.paradigm === 'anthropic'
      ? ('anthropic-messages' as const)
      : provider.paradigm === 'gemini'
        ? ('google-gemini' as const)
        : ('openai-completions' as const);

  return {
    ok: true,
    config: {
      providerKey: provider.id,
      accountId: entry.id,
      modelId: requestName,
      modelRef: `${provider.id}/${requestName}`,
      baseUrl: (provider.baseURL ?? '').trim(),
      apiKey,
      apiProtocol,
      vendorId: 'custom',
    },
    maxOutputTokens:
      typeof entry.maxOutputTokens === 'number' && entry.maxOutputTokens > 0
        ? entry.maxOutputTokens
        : undefined,
  };
}

/** 计划执行载荷（形状对齐渲染端 ChatPlanExecutePayload；fromAbsPath 渲染端备用，服务端用 inlineMarkdown） */
export interface IdePlanExecutePayload {
  inlineMarkdown?: string;
  planTitle?: string;
  fromAbsPath?: string;
}

/** 单轮对话运行入参 */
export interface IdeChatTurnOptions {
  /** 宿主 IDE 窗口 id（事件推送目标） */
  asyncWinId: string;
  /** 会话线程 id */
  threadId: string;
  /** 渲染层选择的模型条目 id（可选，缺省回退默认模型） */
  modelId?: string;
  /** 渲染层流序号（事件透传，迟到事件由渲染层丢弃） */
  streamNonce?: number;
  /** 当前工作区根（记忆注入/读取与抽取依赖；无工作区时相关能力关闭） */
  workspaceRoot?: string;
  /** 是否在本轮结束后执行记忆抽取（由存储层按节奏阈值判定） */
  extractMemory?: boolean;
  /** 计划执行载荷（存在时注入计划全文到 system 上下文） */
  planExecute?: IdePlanExecutePayload;
  /** 历史消息（含本轮用户消息与可选结构化 parts，由存储层提供） */
  history: IdeChatHistoryItem[];
  /** 本轮结束后回调（用于自动命名等存储层收尾） */
  onFinish?: (finalText: string) => void;
  /** 本轮终态回调（completed=正常完成 failed=错误 aborted=中止；会话快照收尾用） */
  onSettled?: (outcome: 'completed' | 'failed' | 'aborted', finalText: string) => void;
}

/** 会话记忆抽取开关与节奏设置（渲染端 settings.agent.memoryExtraction） */
interface IdeMemoryExtractionSetting {
  enabled?: unknown;
}

/** 读取记忆抽取开关（未配置时默认开启） */
function readMemoryExtractionEnabled(): boolean {
  const snapshot = ideSettingsStore.get(
    StoreStorageKey.IdeAsyncSettingsStore,
  ) as { agentCustomization?: { memoryExtraction?: IdeMemoryExtractionSetting } } | undefined;
  const enabled = snapshot?.agentCustomization?.memoryExtraction?.enabled;
  return enabled !== false;
}

/** 记忆抽取节奏阈值（非系统消息计数） */
export interface IdeMemoryExtractionThresholds {
  beforeFirst: number;
  between: number;
}

/** 读取记忆抽取节奏阈值（渲染端设置；未配置时回退默认值） */
export function readIdeMemoryExtractionThresholds(): IdeMemoryExtractionThresholds {
  const snapshot = ideSettingsStore.get(
    StoreStorageKey.IdeAsyncSettingsStore,
  ) as {
    agentCustomization?: { memoryExtraction?: Record<string, unknown> };
  } | undefined;
  const memory = snapshot?.agentCustomization?.memoryExtraction ?? {};
  const toCount = (value: unknown, fallback: number): number =>
    typeof value === 'number' && value >= 0 ? value : fallback;
  return {
    beforeFirst: toCount(memory.minNonSystemMessagesBeforeFirst, 6),
    between: toCount(memory.minNonSystemMessagesBetween, 10),
  };
}

/**
 * 会话结束后异步抽取记忆（fire-and-forget）：
 * 非流式调用模型产出 JSON 记忆条目，写入 memdir 并重建入口索引。
 */
async function extractMemoriesAfterTurn(
  root: string,
  config: AIAssistantRuntimeConfig,
  userText: string,
  assistantText: string,
): Promise<void> {
  try {
    const maxOutputTokens = 2048;
    const prompt =
      `【用户消息】\n${userText.slice(0, 6000)}\n\n【助手回复】\n${assistantText.slice(0, 8000)}`;
    const result = await generateText({
      model: createLanguageModel(config),
      system:
        '你是会话记忆抽取器。从对话中提取值得长期记住的信息（用户偏好、项目事实、技术决策、经验教训）。\n' +
        '只输出一个 JSON 数组，每项形如 {"title": string, "description": string, "type": "preference"|"fact"|"decision"|"lesson", "content": string}；' +
        'content 为完整记忆正文（中文，条理清晰）。没有值得记忆的内容时输出 []。禁止输出任何其他文本。',
      prompt,
      maxOutputTokens,
    });
    const raw = result.text.trim();
    const start = raw.indexOf('[');
    const end = raw.lastIndexOf(']');
    if (start < 0 || end <= start) {
      return;
    }
    const parsed = JSON.parse(raw.slice(start, end + 1)) as unknown;
    if (!Array.isArray(parsed)) {
      return;
    }
    const notes = parsed
      .filter(
        (item): item is { title: string; description: string; type?: string; content: string } =>
          Boolean(item) &&
          typeof (item as { title?: unknown }).title === 'string' &&
          typeof (item as { content?: unknown }).content === 'string' &&
          String((item as { title: unknown }).title).trim().length > 0,
      )
      .map((item) => ({
        title: item.title.trim().slice(0, 60),
        description: String(item.description ?? '').trim().slice(0, 120),
        type: typeof item.type === 'string' ? item.type.trim() : undefined,
        content: item.content.trim().slice(0, 4000),
      }))
      .filter((n) => n.content.length > 0)
      .slice(0, 3);
    if (notes.length === 0) {
      return;
    }
    const written = await appendMemoryNotes(root, notes);
    aiLogger.info(
      `[ide-agent] 记忆抽取完成: files=${written.join(', ')}`,
    );
  } catch (err) {
    // info 抽取失败静默（记忆非关键路径）
    aiLogger.warn(
      `[ide-agent] 记忆抽取失败: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

/** 运行中对话轮条目（控制器 + 启动时间，供会话快照派生） */
export interface IdeRunningTurnEntry {
  /** 中止控制器 */
  controller: AbortController;
  /** 启动时间戳 */
  startedAt: number;
}

/** 运行中对话轮注册表（threadId → 条目） */
const runningTurns = new Map<string, IdeRunningTurnEntry>();

/** 推送事件到宿主 IDE 窗口（子窗口身份解析到宿主；窗口不存在时静默丢弃；供 chatRpc 复用） */
export function pushIdeChatEvent(asyncWinId: string, payload: unknown): void {
  const hostKey = resolveAsyncWindowHostId(asyncWinId) ?? asyncWinId;
  const win = getAsyncWindowById(hostKey);
  if (win && !win.isDestroyed()) {
    win.webContents.send(IDE_CHAT_EVENT_CHANNEL, payload);
  }
}

/** 查询指定线程是否有运行中的对话轮 */
export function isIdeChatRunning(threadId: string): boolean {
  return runningTurns.has(threadId);
}

/** 获取全部运行中对话轮摘要（供会话快照合并运行态） */
export function getIdeRunningTurnSummaries(): Array<{
  threadId: string;
  startedAt: number;
}> {
  return [...runningTurns.entries()].map(([threadId, entry]) => ({
    threadId,
    startedAt: entry.startedAt,
  }));
}

/** 中止指定线程的运行中对话轮（无运行轮时为幂等 no-op） */
export function abortIdeChat(threadId: string): void {
  const entry = runningTurns.get(threadId);
  if (entry) {
    entry.controller.abort();
    aiLogger.info(`[ide-agent] 对话轮已中止: threadId=${threadId}`);
  }
}

/** 工具调用结果渲染为渲染层工具卡片标记（对齐 useStreamingChat 的 tool_result 追加格式） */
function buildToolResultMarker(
  toolName: string,
  rawResult: unknown,
  success: boolean,
): string {
  const text =
    typeof rawResult === 'string' ? rawResult : JSON.stringify(rawResult) ?? '';
  const truncated =
    text.length > TOOL_RESULT_DISPLAY_LIMIT
      ? `${text.slice(0, TOOL_RESULT_DISPLAY_LIMIT)}\n... (truncated)`
      : text;
  return `<tool_result tool="${toolName}" success="${success}">${truncated}</tool_result>\n`;
}

/**
 * 运行一轮 IDE 内置 agent 对话（含工具循环）
 * 事件实时推送渲染层，结束后回调 onFinish 落库
 */
export async function runIdeChatTurn(options: IdeChatTurnOptions): Promise<void> {
  const { asyncWinId, threadId, modelId, streamNonce, history, onFinish, onSettled } =
    options;
  const workspaceRoot = options.workspaceRoot;

  // info OAuth 凭证临期时先刷新（失败不阻断轮次，沿用旧 token）
  await ensureFreshIdeProviderToken(modelId);

  // info 模型解析失败直接回错误事件（渲染层展示错误行；轮次未开始，不触发会话快照）
  const resolution = resolveIdeModelRuntimeConfig(modelId);
  if (!resolution.ok) {
    pushIdeChatEvent(asyncWinId, {
      type: 'error',
      threadId,
      message: resolution.error,
      streamNonce,
    });
    onSettled?.('failed', '');
    return;
  }

  // info 同线程重复发送拒绝（渲染层按钮 loading 已防重，此为兜底）
  if (runningTurns.has(threadId)) {
    pushIdeChatEvent(asyncWinId, {
      type: 'error',
      threadId,
      message: '当前会话已有进行中的对话，请先等待完成或中止',
      streamNonce,
    });
    return;
  }

  const controller = new AbortController();
  runningTurns.set(threadId, { controller, startedAt: Date.now() });

  // info 流式正文累加（含工具标记，落库内容与渲染层流式视图一致）
  const textAcc: TextAccumulator = { text: '' };
  const hasNonce = streamNonce !== undefined;

  try {
    // info 长对话保护：按字符预算截断历史，防止上下文溢出
    const trimmedHistory = trimHistoryByBudget(history);
    // info 历史转模型消息（user 消息含图片引用时构建多模态 content）
    const messages: ModelMessage[] = [];
    for (const item of trimmedHistory) {
      messages.push(await buildModelMessage(item));
    }
    // info 系统提示词动态注入计划执行上下文与工作区记忆索引；工具集按工作区注册（含线程快照写文件工具）
    const system = await buildIdeSystemPrompt(workspaceRoot, options.planExecute);
    const tools = await buildIdeToolSet(workspaceRoot, threadId);

    const streamResult: StreamTextResult<ToolSet, never> = streamText({
      model: createLanguageModel(resolution.config),
      system,
      messages,
      tools,
      stopWhen: stepCountIs(IDE_AGENT_MAX_STEPS),
      abortSignal: controller.signal,
      ...(resolution.maxOutputTokens
        ? { maxOutputTokens: resolution.maxOutputTokens }
        : {}),
    });

    const events = adaptChatStream(
      streamResult,
      { signal: controller.signal },
      textAcc,
    );

    for await (const evt of events) {
      switch (evt.type) {
        case 'text-delta':
          pushIdeChatEvent(asyncWinId, {
            type: 'delta',
            threadId,
            text: evt.content,
            ...(hasNonce ? { streamNonce } : {}),
          });
          break;
        case 'think':
          pushIdeChatEvent(asyncWinId, {
            type: 'thinking_delta',
            threadId,
            text: evt.content,
            ...(hasNonce ? { streamNonce } : {}),
          });
          break;
        case 'tool-call': {
          const argsJson = JSON.stringify(evt.args ?? {});
          textAcc.text += `\n<tool_call tool="${evt.toolName}">${argsJson}</tool_call>\n`;
          pushIdeChatEvent(asyncWinId, {
            type: 'tool_call',
            threadId,
            name: evt.toolName,
            args: argsJson,
            ...(evt.toolCallId ? { toolCallId: evt.toolCallId } : {}),
            ...(hasNonce ? { streamNonce } : {}),
          });
          break;
        }
        case 'tool-result':
          textAcc.text += buildToolResultMarker(evt.toolName, evt.result, true);
          pushIdeChatEvent(asyncWinId, {
            type: 'tool_result',
            threadId,
            name: evt.toolName,
            result:
              typeof evt.result === 'string'
                ? evt.result
                : JSON.stringify(evt.result) ?? '',
            success: true,
            ...(evt.toolCallId ? { toolCallId: evt.toolCallId } : {}),
            ...(hasNonce ? { streamNonce } : {}),
          });
          break;
        case 'tool-error':
          textAcc.text += buildToolResultMarker(
            evt.toolName,
            { isError: true, message: String(evt.error) },
            false,
          );
          pushIdeChatEvent(asyncWinId, {
            type: 'tool_result',
            threadId,
            name: evt.toolName,
            result: String(evt.error),
            success: false,
            ...(evt.toolCallId ? { toolCallId: evt.toolCallId } : {}),
            ...(hasNonce ? { streamNonce } : {}),
          });
          break;
        case 'error':
          // info 用户主动中止：渲染层 abort 流程自行收尾，不回错误事件
          if (evt.code === 'ABORTED') {
            break;
          }
          pushIdeChatEvent(asyncWinId, {
            type: 'error',
            threadId,
            message: evt.message,
            ...(hasNonce ? { streamNonce } : {}),
          });
          onFinish?.(textAcc.text);
          onSettled?.('failed', textAcc.text);
          return;
        default:
          break;
      }
    }

    // info 汇总工具调用记录（日志观测，工具标记已随流式正文渲染）
    const summary = await collectStreamResult(streamResult);
    aiLogger.info(
      `[ide-agent] 对话轮完成: threadId=${threadId}, finishReason=${summary.finishReason ?? 'unknown'}, toolCalls=${summary.toolCalls.length}, chars=${summary.text.length}`,
    );

    // info 按 step 累加 token 用量（totalUsage 部分 Provider 不可靠，对齐 usageObserver 策略）
    let inputTokens = 0;
    let outputTokens = 0;
    let cacheReadTokens = 0;
    try {
      for (const step of (await streamResult.steps) ?? []) {
        const u = extractStepUsage(step as Parameters<typeof extractStepUsage>[0]);
        if (!u) continue;
        inputTokens += u.inputTokens;
        outputTokens += u.outputTokens;
        cacheReadTokens += u.cachedTokens;
      }
    } catch {
      // info 中止等场景无用量可取，静默跳过
    }
    const usage =
      inputTokens > 0 || outputTokens > 0
        ? { inputTokens, outputTokens, cacheReadTokens }
        : undefined;

    // info 用量事件落盘（面板数据源；统计开关由渲染层设置控制读取侧）
    if (usage) {
      recordUsageEvent({
        at: Date.now(),
        modelId: resolution.config.modelId,
        input: usage.inputTokens,
        output: usage.outputTokens,
        cacheRead: usage.cacheReadTokens,
      });
    }

    // info 本轮有文件写入时生成待审阅补丁（渲染层审阅卡数据源）
    let pendingAgentPatches: Awaited<ReturnType<typeof buildPendingPatchesForThread>> = [];
    if (workspaceRoot) {
      try {
        pendingAgentPatches = await buildPendingPatchesForThread(threadId);
      } catch (err) {
        aiLogger.warn(
          `[ide-agent] 补丁生成失败: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }

    pushIdeChatEvent(asyncWinId, {
      type: 'done',
      threadId,
      text: textAcc.text,
      ...(pendingAgentPatches.length > 0 ? { pendingAgentPatches } : {}),
      ...(usage ? { usage } : {}),
      ...(hasNonce ? { streamNonce } : {}),
    });
    onFinish?.(textAcc.text);
    onSettled?.('completed', textAcc.text);

    // info 会话记忆抽取（fire-and-forget；不阻塞事件收尾与窗口关闭；节奏由存储层判定）
    if (workspaceRoot && options.extractMemory === true && readMemoryExtractionEnabled()) {
      const lastUser =
        [...history].reverse().find((h) => h.role === 'user')?.content ?? '';
      void extractMemoriesAfterTurn(
        workspaceRoot,
        resolution.config,
        lastUser,
        summary.text,
      ).finally(() => {
        /* 抽取异常已在内部兜底 */
      });
    }
  } catch (err) {
    // info 中止异常（AbortError）：静默收尾，保留部分输出由渲染层刷新读取
    if (controller.signal.aborted) {
      onFinish?.(textAcc.text);
      onSettled?.('aborted', textAcc.text);
      return;
    }
    const message = err instanceof Error ? err.message : String(err);
    aiLogger.error(`[ide-agent] 对话轮失败: threadId=${threadId}, error=${message}`);
    pushIdeChatEvent(asyncWinId, {
      type: 'error',
      threadId,
      message,
      ...(hasNonce ? { streamNonce } : {}),
    });
    onSettled?.('failed', textAcc.text);
  } finally {
    runningTurns.delete(threadId);
  }
}

/** 生成消息 id（msg-<ts>-<rand>，对齐渲染层乐观消息 id 形态） */
export function createIdeChatMessageId(role: 'user' | 'assistant'): string {
  return `msg-${Date.now()}-${role === 'user' ? 'u' : 'a'}-${randomUUID().slice(0, 6)}`;
}
