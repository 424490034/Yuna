/**
 * settingsActionsRpc — IDE 设置域扩展 action（/ide/settings-actions/rpc）
 *
 * 承载非 get/set 的设置类通道：
 * - discoverProviderModels：调用宿主 listModels 拉取 provider 模型列表
 * - importBotSkillFolder：选目录并解析 SKILL.md
 * - workspaceAgent get/set：项目级 agent 配置切片持久化（.yuna/agent.json）
 * - resetYunaDir：重置 IDE 数据目录（备份后清空）
 */
import { app, dialog } from 'electron';
import path from 'node:path';
import fs from 'node:fs/promises';
import type { LogicFuncProps } from '../../router';
import { listModels } from '../../../aiHelper/ai/provider/listModels';
import {
  resolveModelMaterializationPolicy,
  type ProviderModelCatalog,
} from '../../../aiHelper/ai/provider/providerModelCatalogCore';
import {
  catalogToModelItems,
  discoverProviderModelCatalog,
  readProviderModelCatalog,
} from '../../../aiHelper/ai/provider/providerModelCatalogStore';
import { readIdeRootForWindow } from './workspaceWindowRoots';
import {
	discoverOAuthProviderModels,
	resolveProviderOauthKind,
} from './oauthModelDiscover';
import { buildProviderIdentityHeaders } from '../../../aiRuntime/ide/chat/providerIdentityRuntime';
import { normalizeSubagent } from '../../../aiRuntime/ide/subagents/subagentProfileCore';
import { normalizeConfiguredRulesFromOrigin } from '../../../aiRuntime/ide/chat/agentMessagePrepCore';
import { parseWorkspaceAgentJson } from '../../../aiRuntime/ide/chat/workspaceAgentJsonCore';
import {
  notifyPromptCatalogChanged,
  readAgentBehaviorState,
  writeAgentBehaviorState,
} from './agentBehaviorSettingsCore';
import {
  readTerminalSettings,
  writeTerminalSettings,
} from '../../../aiRuntime/ide/terminal/terminalSettingsCore';
import { handlePersonaAction } from './personaRpc';
import { aiLogger } from '../../../logger';
import { invalidateJsonFileCache } from './settingsDiskCache';
import { clearProviderModelCatalogData } from '../../../aiHelper/ai/provider/providerModelCatalogStorage';

export type IdeSettingsActionsReq = {
  action?: string;
  payload?: Record<string, unknown>;
};

export type IdeSettingsActionsResp = {
  ok: boolean;
  error?: string;
  [key: string]: unknown;
};

type Props = LogicFuncProps<IdeSettingsActionsReq, IdeSettingsActionsResp>;

/** 渲染层 UserLlmProvider 的宽松读取形状 */
type ProviderPayload = {
  id?: unknown;
  displayName?: unknown;
  paradigm?: unknown;
  apiKey?: unknown;
  baseURL?: unknown;
  /** 每提供商代理覆盖（discover 时按覆盖 + 全局归并解析代理） */
  proxy?: unknown;
};

/** IDE paradigm → listModels ApiProtocol 映射 */
function toApiProtocol(paradigm: unknown): 'openai-completions' | 'anthropic-messages' | 'google-gemini' {
  const value = String(paradigm ?? '');
  if (value === 'anthropic') {
    return 'anthropic-messages';
  }
  if (value === 'gemini') {
    return 'google-gemini';
  }
  return 'openai-completions';
}

/** 发现条目形状（渲染层消费） */
type DiscoveredModel = {
  id: string;
  displayName: string;
  contextWindowTokens?: number;
  maxOutputTokens?: number;
  supportsVision?: boolean;
};

/** 目录条目转发现条目（displayName 缺省回退 id，已知元数据随条目透传） */
function catalogToDiscoverModels(catalog: ProviderModelCatalog): DiscoveredModel[] {
  return catalogToModelItems(catalog).map((item) => ({
    id: item.id,
    displayName: item.name ?? item.id,
    ...(item.metadata?.contextWindow !== undefined
      ? { contextWindowTokens: item.metadata.contextWindow }
      : {}),
    ...(item.metadata?.maxOutputTokens !== undefined
      ? { maxOutputTokens: item.metadata.maxOutputTokens }
      : {}),
    ...(item.metadata?.supportsVision !== undefined
      ? { supportsVision: item.metadata.supportsVision }
      : {}),
  }));
}

/** 从目录解析 SKILL.md（name/description/slug/content） */
async function parseSkillFromDir(
  dirAbs: string,
): Promise<{ ok: boolean; error?: string; skill?: Record<string, string> }> {
  const skillMdPath = path.join(dirAbs, 'SKILL.md');
  let raw: string;
  try {
    raw = await fs.readFile(skillMdPath, 'utf-8');
  } catch {
    return { ok: false, error: 'missing-skill-md' };
  }
  // info frontmatter 提取 name/description（--- 包围 key: value）
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(raw);
  let name = '';
  let description = '';
  if (match) {
    for (const line of match[1].split(/\r?\n/)) {
      const idx = line.indexOf(':');
      if (idx <= 0) continue;
      const key = line.slice(0, idx).trim();
      const value = line.slice(idx + 1).trim();
      if (key === 'name' && !name) {
        name = value;
      } else if (key === 'description' && !description) {
        description = value;
      }
    }
  }
  if (!name) {
    return { ok: false, error: 'invalid-skill' };
  }
  const slug = path.basename(dirAbs).toLowerCase().replace(/[^a-z0-9-]/g, '-');
  // info 正文剥离 frontmatter
  const content = match ? raw.slice(raw.indexOf('---', 3) + 3).trim() : raw.trim();
  return {
    ok: true,
    skill: {
      name,
      description,
      slug: slug || name.toLowerCase(),
      content: content || raw.trim(),
    },
  };
}

/**
 * 提示词覆盖变更联动已下沉至 agentBehaviorSettingsCore（设置面板与公共路由共用）
 */

/** Bots 面板可绑定 Agent 项 */
type BotAgentOption = {
  /** Agent id（写入渠道 agentId，运行时据此加载人设/工具/MCP/权限档位） */
  id: string;
  /** 展示名称（缺省回退 id） */
  name: string;
  /** 权限档位（面板提示该 Agent 在无头会话下的安全档位） */
  permissionMode: string;
};

/**
 * 列出可绑定的 Agent。
 * 数据源为子智能体注册中心（预置 + 自定义），与渠道运行时读取人设的来源一致；
 * 存储不可用时返回空列表，面板下拉退化为「不绑定」而非报错。
 */
async function listBotAgents(): Promise<{
  ok: boolean;
  agents: BotAgentOption[];
  message?: string;
}> {
  try {
    const { getSubagentRegistry } = await import(
      '../../../aiRuntime/agents/subagents/SubagentRegistry'
    );
    const registry = getSubagentRegistry();
    await registry.load();
    const agents = registry.listAll().map((item) => ({
      id: item.id,
      name: (item.name ?? '').trim() || item.id,
      permissionMode: item.permissionMode ?? 'default',
    }));
    return { ok: true, agents };
  } catch (err) {
    return {
      ok: false,
      agents: [],
      message: err instanceof Error ? err.message : String(err),
    };
  }
}

/** /ide/settings-actions/rpc 入口 */
export default async function (props: Props): Promise<IdeSettingsActionsResp> {
  const body = (props?.requestBody?.body ?? {}) as Record<string, unknown>;
  const action = typeof body.action === 'string' ? body.action : '';
  // info 调用方窗口身份：项目级配置按窗口生效根解析（窗口级工作区隔离）
  const yunaWinId = typeof body.yunaWinId === 'string' ? body.yunaWinId : '';
  const payload = (body.payload ?? {}) as Record<string, unknown>;

  // info 多人设 action 统一分发（列表/增删改/启停/生效/文件/开关）
  if (action.startsWith('settings:agentPersona')) {
    return await handlePersonaAction(action, payload, yunaWinId);
  }

  switch (action) {
    // info 模型发现：调 provider /models 接口（无 baseURL 时用协议默认端点）
    case 'settings:discoverProviderModels': {
      const provider = (payload.provider ?? {}) as ProviderPayload;
      // info OAuth 提供商改走通道权威发现（标准 /models 端点不接受 OAuth token，直打必 401）
      const oauthKind = resolveProviderOauthKind(provider);
      if (oauthKind) {
        return await discoverOAuthProviderModels(provider, oauthKind);
      }
      const apiKey = typeof provider.apiKey === 'string' ? provider.apiKey.trim() : '';
      const baseURL = typeof provider.baseURL === 'string' ? provider.baseURL.trim() : '';
      // info 权威缓存键：provider 标识（缺省回退通用标识）
      const providerId =
        typeof provider.id === 'string' && provider.id.trim() ? provider.id.trim() : 'ide-custom';
      // info 物化策略：协议 / 端点 / 构建版本共同决定模型目录键，避免不同策略互相覆盖
      const materializationPolicy = resolveModelMaterializationPolicy({
        apiProtocol: toApiProtocol(provider.paradigm),
        baseUrl: baseURL,
        buildVersion: app.getVersion(),
      });
      try {
        // info 身份预设请求头（跨模块延迟加载，避免 IDE 聊天服务重依赖链进入本 RPC 静态图）
        const { readProviderIdentitySettings } = await import(
          '../../../aiRuntime/ide/chat/ideChatService'
        );
        // info 提供商有效代理（覆盖 + 全局 + env 链归并；未启用回退全局 fetch）
        const { resolveIdeProviderFetch } = await import(
          '../../../aiRuntime/ide/chat/ideProviderProxyStore'
        );
        const discoveryFetch = await resolveIdeProviderFetch(
          provider.proxy,
          globalThis.fetch,
          // info env 键段取请求范式（anthropic/gemini/openai-compatible）
          typeof provider.paradigm === 'string' && provider.paradigm.trim()
            ? provider.paradigm.trim()
            : undefined,
        );
        // info 冷启动单飞：同 provider + 策略的并发发现只请求一次，成功按策略落库
        const catalog = await discoverProviderModelCatalog({
          providerId,
          materializationPolicy,
          discover: () =>
            listModels({
              apiProtocol: toApiProtocol(provider.paradigm),
              ...(baseURL ? { baseUrl: baseURL } : {}),
              ...(apiKey ? { apiKey } : {}),
              vendorId: providerId,
              headers: buildProviderIdentityHeaders(
                readProviderIdentitySettings(),
                app.getVersion(),
              ),
              fetchImpl: discoveryFetch,
            }),
        });
        return { ok: true, models: catalogToDiscoverModels(catalog) };
      } catch (err) {
        // info 刷新失败：失败不覆盖成功目录，按策略读取上次成功快照并标注 stale
        const catalog = readProviderModelCatalog(providerId, materializationPolicy);
        if (catalog && catalog.models.length > 0) {
          const reason = err instanceof Error ? err.message : String(err);
          return {
            ok: true,
            models: catalogToDiscoverModels(catalog),
            stale: true,
            staleAt: catalog.updatedAt,
            message: `模型列表刷新失败，已展示上次缓存：${reason}`,
          };
        }
        // info 无缓存：维持失败语义
        return {
          ok: false,
          message: err instanceof Error ? err.message : String(err),
        };
      }
    }

    // info bot 连接测试：配置预检 + 真实凭据验证（飞书换 app_access_token；渲染层传参为集成对象本体）
    case 'settings:testBotConnection': {
      const { testBotIntegrationConnection } = await import(
        '../../../aiRuntime/ide/chat/botConnectivityCore'
      );
      // info 渲染层直接传 BotIntegrationConfig 对象（无 {bot:...} 包装）
      const result = await testBotIntegrationConnection(payload);
      return { ok: result.ok, message: result.message };
    }

    // info bot 技能导入：选择目录并解析 SKILL.md
    case 'settings:importBotSkillFolder': {
      const result = await dialog.showOpenDialog({
        properties: ['openDirectory'],
      });
      if (result.canceled || result.filePaths.length === 0) {
        return { ok: false, canceled: true };
      }
      const parsed = await parseSkillFromDir(result.filePaths[0]);
      if (!parsed.ok) {
        return { ok: false, error: parsed.error };
      }
      return { ok: true, skill: parsed.skill };
    }

    // info 技能包检查：zip/目录扫描多技能
    case 'settings:inspectSkillPackage': {
      try {
        const source = payload.source === 'zip' ? 'zip' : 'directory';
        const packagePath = typeof payload.path === 'string' ? payload.path : '';
        if (!packagePath) {
          return { ok: false, error: 'missing-path' };
        }
        const { inspectSkillPackage } = await import('../../../aiRuntime/ide/skills/skillPackageImport');
        const res = await inspectSkillPackage(source, packagePath);
        return {
          ok: res.ok,
          skills: res.skills,
          error: res.error,
          requiresApproval: res.requiresApproval,
          findings: res.findings,
        };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : String(err),
          skills: [],
          requiresApproval: false,
          findings: [],
        };
      }
    }

    // info 技能包安装：全局(~/.yuna/skills) / 工作区(<root>/.yuna/skills)
    case 'settings:installSkillPackage': {
      try {
        const source = payload.source === 'zip' ? 'zip' : 'directory';
        const packagePath = typeof payload.path === 'string' ? payload.path : '';
        const scope = payload.scope === 'workspace' ? 'workspace' : 'global';
        const skills = Array.isArray(payload.skills) ? (payload.skills as Array<Record<string, unknown>>) : [];
        const overwrite = payload.overwrite === true;
        // info 脚本审批必须由调用方显式传 true，缺省一律视为未批准
        const approveScripts = payload.approveScripts === true;
        const expectedIntegrity =
          typeof payload.expectedIntegrity === 'string' ? payload.expectedIntegrity : undefined;
        if (!packagePath) {
          return { ok: false, error: 'missing-path' };
        }
        const root = readIdeRootForWindow(yunaWinId);
        const { installSkillPackage } = await import('../../../aiRuntime/ide/skills/skillPackageImport');
        const res = await installSkillPackage({
          source,
          path: packagePath,
          scope,
          skills: skills
            .filter((s) => typeof s.slug === 'string')
            .map((s) => ({ slug: String(s.slug), relPath: typeof s.relPath === 'string' ? s.relPath : String(s.slug) })),
          overwrite,
          workspaceRoot: root,
          approveScripts,
          expectedIntegrity,
        });
        return { ...res };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err), installed: [], conflicts: [], failed: [] };
      }
    }

    // info 技能包发布：清单校验 + 发布前密钥扫描 + zip/tar 归档
    case 'settings:publishSkillPackage': {
      const skillDir = typeof payload.path === 'string' ? payload.path.trim() : '';
      if (!skillDir) {
        return { ok: false, error: 'missing-path', secrets: [], errors: ['missing-path'] };
      }
      const format = payload.format === 'tar' ? 'tar' : 'zip';
      const artifactPath =
        typeof payload.artifactPath === 'string' && payload.artifactPath.trim()
          ? payload.artifactPath.trim()
          : path.join(skillDir, format === 'tar' ? 'skill-package.tar.gz' : 'skill-package.zip');
      const { publishSkillPackage } = await import(
        '../../../aiRuntime/ide/skills/skillPackagePublish'
      );
      const result = await publishSkillPackage({ skillDir, artifactPath, format });
      return {
        ok: result.ok,
        artifactPath: result.artifactPath,
        format: result.format,
        manifest: result.manifest,
        secrets: result.secrets,
        errors: result.errors,
      };
    }

    // info Bots 面板 → Channels 运行时桥接（实现在 botChannelsBridgeRpc.ts）
    case 'settings:syncBotChannels': {
      const { syncBotChannels } = await import('./botChannelsBridgeRpc');
      return syncBotChannels(payload);
    }

    // info Bots 面板状态查询（实现在 botChannelsBridgeRpc.ts）
    case 'settings:botChannelStatus': {
      const { botChannelStatus } = await import('./botChannelsBridgeRpc');
      return botChannelStatus(payload);
    }

    // info Bots 面板 Agent 下拉数据源：列出可绑定的 Agent（id / 名称 / 权限档位）
    case 'settings:listBotAgents': {
      return listBotAgents();
    }

    // info 微信机器人扫码登录四通道（实现在 wechatBotRpc.ts）
    case 'settings:wechatBotStartScan': {
      const { startScan } = await import('./wechatBotRpc');
      return startScan(payload);
    }
    case 'settings:wechatBotPollStatus': {
      const { pollStatus } = await import('./wechatBotRpc');
      return pollStatus(payload);
    }
    case 'settings:wechatBotSubmitVerifyCode': {
      const { submitVerifyCode } = await import('./wechatBotRpc');
      return submitVerifyCode(payload);
    }
    case 'settings:wechatBotCancelScan': {
      const { cancelScan } = await import('./wechatBotRpc');
      return cancelScan(payload);
    }
    case 'settings:wechatBotDisconnect': {
      const { disconnect } = await import('./wechatBotRpc');
      return disconnect(payload);
    }
    case 'settings:wechatBotListAccounts': {
      const { listAccounts } = await import('./wechatBotRpc');
      return listAccounts();
    }

    // info 项目级 agent 配置读取（.yuna/agent.json）：解析走纯核心；损坏文件改名隔离（.corrupt-<ts>.bak）防反复解析失败
    case 'workspaceAgent:get': {
      // info 项目级 agent 配置按调用窗口生效根读取（editor 窗口读自身项目）
      const root = readIdeRootForWindow(yunaWinId);
      if (!root) {
        return { ok: true, slice: {} };
      }
      const filePath = path.join(root, '.yuna', 'agent.json');
      try {
        const raw = await fs.readFile(filePath, 'utf-8');
        const parsed = parseWorkspaceAgentJson(raw);
        if (parsed.quarantined) {
          // info 静默隔离：改名 .corrupt-<ts>.bak 留痕原始内容，返回空配置继续（不抛错不中断）
          const backupPath = `${filePath}.corrupt-${Date.now()}.bak`;
          await fs.rename(filePath, backupPath).catch(() => {});
          aiLogger.error(`[settings] .yuna/agent.json 损坏已隔离: ${backupPath}`);
          return { ok: true, slice: {} };
        }
        return { ok: true, slice: parsed.slice };
      } catch {
        // info 文件不存在等读取失败：项目级切片视为空
        return { ok: true, slice: {} };
      }
    }

    // info 项目级 agent 配置写入（subagents/rules 元素经核心归一：非法剔除 / 字段回退 / enabled 默认）
    case 'workspaceAgent:set': {
      // info 项目级 agent 配置按调用窗口生效根写入（editor 窗口写自身项目）
      const root = readIdeRootForWindow(yunaWinId);
      if (!root) {
        return { ok: false, error: 'no-workspace' };
      }
      const slice = (payload.slice ?? {}) as Record<string, unknown>;
      const subagents = Array.isArray(slice.subagents)
        ? slice.subagents
            .map((s) => normalizeSubagent(s, 'project'))
            .filter((s): s is NonNullable<typeof s> => s !== null)
        : [];
      // info rules 与 subagents 同级归一：非法条目剔除（防御脏数据落盘），数量差异留痕
      const rawRules = Array.isArray(slice.rules) ? slice.rules : [];
      const { rules, droppedCount } = normalizeConfiguredRulesFromOrigin(
        rawRules,
        'project',
      );
      if (droppedCount > 0) {
        aiLogger.warn(`[settings] workspaceAgent:set 丢弃 ${droppedCount} 条非法规则`);
      }
      const normalized = {
        rules,
        skills: Array.isArray(slice.skills) ? slice.skills : [],
        subagents,
      };
      try {
        const dir = path.join(root, '.yuna');
        await fs.mkdir(dir, { recursive: true });
        await fs.writeFile(path.join(dir, 'agent.json'), JSON.stringify(normalized, null, 2), 'utf-8');
        return { ok: true };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    }

    // info 内置提示词目录查询（合并覆盖视图：条目 + 默认正文 + override 状态 + stale 标注）
    case 'promptCatalog:list': {
      const { readPromptOverridesSafe } = await import(
        '../../../aiRuntime/ide/prompts/promptCatalogStore'
      );
      const { getBuiltinPrompt, listBuiltinPrompts } = await import(
        '../../../aiRuntime/ide/prompts/builtinPromptCatalog'
      );
      const overrides = readPromptOverridesSafe();
      const items = listBuiltinPrompts().map((item) => {
        const override = overrides[item.key] ?? null;
        const defaultText = getBuiltinPrompt(item.key)?.defaultText ?? '';
        return {
          ...item,
          defaultText,
          override: override
            ? { ...override, stale: override.baseVersion !== item.version }
            : null,
        };
      });
      return { ok: true, items };
    }

    // info 提示词覆盖读取（单 key）
    case 'promptCatalog:getOverride': {
      const key = typeof payload.key === 'string' ? payload.key : '';
      if (!key) {
        return { ok: false, error: 'invalid-key' };
      }
      const { readPromptOverridesSafe } = await import(
        '../../../aiRuntime/ide/prompts/promptCatalogStore'
      );
      const override = readPromptOverridesSafe()[key] ?? null;
      return { ok: true, override };
    }

    // info 提示词覆盖写入（校验：key 存在 / 非 readonly / 32KB 上限；副作用：失效缓存 + 广播）
    case 'promptCatalog:setOverride': {
      const key = typeof payload.key === 'string' ? payload.key : '';
      const text = typeof payload.text === 'string' ? payload.text : '';
      if (!key || !text.trim()) {
        return { ok: false, error: 'invalid-payload' };
      }
      const { readPromptOverridesSafe } = await import(
        '../../../aiRuntime/ide/prompts/promptCatalogStore'
      );
      const { getBuiltinPrompt, PROMPT_OVERRIDE_MAX_CHARS } = await import(
        '../../../aiRuntime/ide/prompts/builtinPromptCatalog'
      );
      const builtin = getBuiltinPrompt(key);
      if (!builtin) {
        return { ok: false, error: 'unknown-key' };
      }
      if (builtin.readonly) {
        return { ok: false, error: 'readonly-key' };
      }
      if (text.length > PROMPT_OVERRIDE_MAX_CHARS) {
        return { ok: false, error: 'too-large' };
      }
      const { settingsStore } = await import('./settingsRpc');
      const { StoreStorageKey } = await import('../../../../consts');
      const snapshot =
        (settingsStore.get(StoreStorageKey.IdeYunaSettingsStore) as Record<string, unknown> | undefined) ?? {};
      const catalogRaw = snapshot.promptCatalog as Record<string, unknown> | undefined;
      const overrides = {
        ...((catalogRaw?.overrides as Record<string, unknown>) ?? {}),
      };
      overrides[key] = {
        text,
        baseVersion: builtin.version,
        updatedAt: Date.now(),
      };
      settingsStore.set(StoreStorageKey.IdeYunaSettingsStore, {
        ...snapshot,
        promptCatalog: { ...(catalogRaw ?? {}), overrides },
      });
      // info 设置快照已落盘，失效磁盘读取缓存避免同尺寸同毫秒误命中旧内容
      invalidateJsonFileCache();
      await notifyPromptCatalogChanged();
      const stale = readPromptOverridesSafe()[key]?.baseVersion !== builtin.version;
      return { ok: true, stale };
    }

    // info 提示词覆盖清除（恢复默认；副作用：失效缓存 + 广播）
    case 'promptCatalog:clearOverride': {
      const key = typeof payload.key === 'string' ? payload.key : '';
      if (!key) {
        return { ok: false, error: 'invalid-key' };
      }
      const { settingsStore } = await import('./settingsRpc');
      const { StoreStorageKey } = await import('../../../../consts');
      const snapshot =
        (settingsStore.get(StoreStorageKey.IdeYunaSettingsStore) as Record<string, unknown> | undefined) ?? {};
      const catalogRaw = snapshot.promptCatalog as Record<string, unknown> | undefined;
      const overrides = {
        ...((catalogRaw?.overrides as Record<string, unknown>) ?? {}),
      };
      if (key in overrides) {
        delete overrides[key];
        settingsStore.set(StoreStorageKey.IdeYunaSettingsStore, {
          ...snapshot,
          promptCatalog: { ...(catalogRaw ?? {}), overrides },
        });
        // info 设置快照已落盘，失效磁盘读取缓存
        invalidateJsonFileCache();
        await notifyPromptCatalogChanged();
      }
      return { ok: true };
    }

    // info IDE 工具提示词同步：IDE catalog 七件套 description → 提示词目录动态注册（幂等；广播刷新面板）
    case 'promptCatalog:syncToolPrompts': {
      const { buildIdePromptDefs } = await import(
        '../../../aiRuntime/ide/prompts/idePromptSyncCore'
      );
      const { registerDynamicPrompts, getBuiltinPrompt } = await import(
        '../../../aiRuntime/ide/prompts/builtinPromptCatalog'
      );
      const { getIdeToolCatalogEntry } = await import(
        '../../../ai/tools/ide/proxy/ideToolCatalog'
      );
      const defs = buildIdePromptDefs({
        read: getIdeToolCatalogEntry('read'),
        write: getIdeToolCatalogEntry('write'),
        edit: getIdeToolCatalogEntry('edit'),
        grep: getIdeToolCatalogEntry('grep'),
        glob: getIdeToolCatalogEntry('glob'),
        ast_grep: getIdeToolCatalogEntry('ast_grep'),
        bash: getIdeToolCatalogEntry('bash'),
      });
      registerDynamicPrompts(defs);
      await notifyPromptCatalogChanged();
      const keys = defs.map((d) => d.key);
      const synced = keys.filter((k) => getBuiltinPrompt(k) !== null);
      aiLogger.info(`[settings] promptCatalog:syncToolPrompts 完成: count=${synced.length}/${keys.length}`);
      return { ok: true, keys: synced, total: synced.length };
    }

    // info agent 行为档位读取（persona 语气 / delegationBias 委派策略 / 自定义身份与人设）
    case 'settings:agentBehaviorGet': {
      return { ok: true, behavior: await readAgentBehaviorState() };
    }

    // info agent 行为档位写入（归一后落盘；失效线程级提示词快照 + 广播，新轮生效）
    case 'settings:agentBehaviorSet': {
      return await writeAgentBehaviorState(payload.behavior);
    }

    // info 终端设置读取（空闲回收分钟数；0=禁用；缺省回落默认 10 分钟）
    case 'settings:terminalGet': {
      return { ok: true, terminal: readTerminalSettings() };
    }

    // info 终端设置写入（归一后落盘；空闲回收扫描按周期即时读取，无需重启）
    case 'settings:terminalSet': {
      return { ok: true, terminal: writeTerminalSettings(payload.terminal) };
    }

    // info 重置 IDE 数据目录（备份 .yuna 后清空：目录 + 全部 IDE_YUNA store + 运行态联动中止）
    case 'workspaceAgent:resetYunaDir': {
      // info 重置目标按调用窗口生效根解析
      const root = readIdeRootForWindow(yunaWinId);
      const dataDir = root ? path.join(root, '.yuna') : null;
      let backupPath: string | null = null;
      try {
        if (dataDir) {
          const exists = await fs
            .stat(dataDir)
            .then(() => true)
            .catch(() => false);
          if (exists) {
            const stamp = new Date().toISOString().replace(/[:.]/g, '-');
            backupPath = `${dataDir}.backup-${stamp}`;
            await fs.cp(dataDir, backupPath, { recursive: true });
            await fs.rm(dataDir, { recursive: true, force: true });
          }
        }
        // info 清空 settings store 中全部 IDE_YUNA 键（模型/用量开关等配置）
        const { settingsStore } = await import('./settingsRpc');
        const { StoreStorageKey } = await import('../../../../consts');
        for (const key of Object.values(StoreStorageKey)) {
          if (typeof key === 'string' && key.startsWith('IDE_YUNA')) {
            settingsStore.delete(key);
          }
        }
        // info 设置快照已清空，失效磁盘读取缓存
        invalidateJsonFileCache();
        // info 模型目录已拆到独立存储，重置时同步清空，避免旧目录残留
        clearProviderModelCatalogData();
        // info 跨 store 清理（各独立存储文件 + 运行态中止：会话/工作区/快照/用量/插件/团队）
        const { clearIdeChatStore } = await import('./chatRpc');
        const { clearIdeWorkspaceStore } = await import('./workspaceRpc');
        const { clearIdeAgentSnapshotStore } = await import(
          '../../../aiRuntime/ide/chat/agentSnapshotService'
        );
        const { clearIdeUsageStore } = await import('../../../aiRuntime/ide/chat/ideChatService');
        const { clearIdePluginStore } = await import('../../../aiRuntime/ide/plugins/PluginManagerService');
        const { clearIdeTeamStore } = await import('../../../aiRuntime/ide/team/ideTeamOrchestrator');
        clearIdeChatStore();
        clearIdeWorkspaceStore();
        clearIdeAgentSnapshotStore();
        clearIdeUsageStore();
        clearIdePluginStore();
        clearIdeTeamStore();
        return { ok: true, backupPath };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    }

    default:
      return { ok: false, error: 'invalid-action' };
  }
}
