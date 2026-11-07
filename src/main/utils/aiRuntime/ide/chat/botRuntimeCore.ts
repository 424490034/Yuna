/**
 * botRuntimeCore — 渠道 Bot 运行时档案解析纯核心（洋葱圈 Core 层）
 *
 * 职责：把渠道配置上的 custom.bot_meta（Bots 面板写入的人设/技能/白名单/模型/Agent）
 * 解析为运行时可直接消费的档案对象。本模块无 IO、无 Electron 依赖，可单测。
 *
 * 权限档位复用：Agent 的 permissionMode（default/acceptEdits/plan/auto/bypassPermissions）
 * 映射为渠道无头门的三档策略（strict/readonly_auto/permissive），
 * 保证「桌面端对话」与「机器人无头会话」共用同一套安全语义。
 */

/** 渠道无头门策略（与 channelHeadlessGateCore 的三档一致） */
export type BotChannelPolicy = 'strict' | 'readonly_auto' | 'permissive';

/** Bot 技能项（渲染层 AgentSkill 形状的最小子集） */
export type BotRuntimeSkill = {
  slug?: string;
  name?: string;
  description?: string;
  content?: string;
  enabled?: boolean;
};

/** 解析后的 Bot 运行时档案 */
export type BotRuntimeProfile = {
  /** 自定义人设（空串表示未配置，回落渠道默认提示词） */
  systemPrompt: string;
  /** 启用的技能清单（已过滤空内容与停用项） */
  skills: BotRuntimeSkill[];
  /** 技能 slug 列表（供 skillLoader 白名单过滤使用；为空表示不按技能过滤） */
  skillSlugs: string[];
  /** 默认工作目录 */
  defaultWorkspaceRoot: string;
  /** 允许访问的工作目录清单 */
  workspaceRoots: string[];
  /** 允许对话的用户 ID（空数组表示不限制） */
  allowedUserIds: string[];
  /** 绑定的推理模型（渲染层模型目录条目 id；空串表示跟随全局默认） */
  model: string;
  /** 绑定的 Agent id（负责人设/工具/MCP；空串表示不绑定） */
  agentId: string;
  /** 由 Agent 权限档位映射出的渠道无头门策略（无 Agent 绑定时为 null） */
  policy: BotChannelPolicy | null;
  /** 是否允许私聊工作区编排（群聊始终不生效） */
  orchestrationEnabled: boolean;
  /** 控制室工作区根（空串表示使用 userData 沙箱） */
  supervisorWorkspaceRoot: string;
  /** 单次派发默认等待秒数（0 表示立即返回） */
  orchestrationWaitSeconds: number;
  /** 编排任务最长执行毫秒数 */
  orchestrationTaskTimeoutMs: number;
  /** 渠道 owner 用户 id 列表（编排白名单） */
  ownerIds: string[];
};

/** 默认档案（无 bot_meta 时的安全缺省） */
export function createEmptyBotRuntimeProfile(): BotRuntimeProfile {
  return {
    systemPrompt: '',
    skills: [],
    skillSlugs: [],
    defaultWorkspaceRoot: '',
    workspaceRoots: [],
    allowedUserIds: [],
    model: '',
    agentId: '',
    policy: null,
    orchestrationEnabled: true,
    supervisorWorkspaceRoot: '',
    orchestrationWaitSeconds: 30,
    orchestrationTaskTimeoutMs: 30 * 60 * 1000,
    ownerIds: [],
  };
}

/** 读取有限数字并裁剪到区间；非法值返回 fallback */
function readClampedNumber(
  value: unknown,
  fallback: number,
  min: number,
  max: number,
): number {
  const num =
    typeof value === 'number' && Number.isFinite(value)
      ? value
      : typeof value === 'string' && value.trim() !== ''
        ? Number(value)
        : Number.NaN;
  if (!Number.isFinite(num)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, Math.floor(num)));
}

/** 宽松对象读取 */
function obj(v: unknown): Record<string, unknown> {
  return v && typeof v === 'object' && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : {};
}

/** 宽松字符串读取（trim 后空串返回 undefined） */
function str(v: unknown): string | undefined {
  if (typeof v !== 'string') {
    return undefined;
  }
  const t = v.trim();
  return t === '' ? undefined : t;
}

/** 字符串数组归一（过滤非字符串与空串） */
function strList(v: unknown): string[] {
  if (!Array.isArray(v)) {
    return [];
  }
  return v
    .map((item) => (typeof item === 'string' ? item.trim() : ''))
    .filter((item) => item !== '');
}

/** 解析单个技能项（内容为空的视为未配置，直接丢弃） */
function parseSkill(raw: unknown): BotRuntimeSkill | null {
  const src = obj(raw);
  const content = str(src.content);
  if (!content) {
    return null;
  }
  return {
    slug: str(src.slug),
    name: str(src.name),
    description: str(src.description),
    content,
    enabled: src.enabled !== false,
  };
}

/** 归一技能清单：丢弃空内容项与停用项 */
function parseSkills(raw: unknown): BotRuntimeSkill[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const result: BotRuntimeSkill[] = [];
  for (const item of raw) {
    const skill = parseSkill(item);
    if (skill && skill.enabled) {
      result.push(skill);
    }
  }
  return result;
}

/**
 * Agent 权限档位 → 渠道无头门策略映射。
 *
 * 渠道为无头会话（无 UI 可确认），因此
 * - plan / default：最保守，落到 strict（连只读白名单都不走快速路径）
 * - acceptEdits / auto：允许常规只读与安全 shell，落到 readonly_auto
 * - bypassPermissions：用户显式放开，落到 permissive
 */
export function mapAgentPermissionToChannelPolicy(
  permissionMode: unknown,
): BotChannelPolicy {
  const mode = String(permissionMode ?? '')
    .trim()
    .toLowerCase();
  switch (mode) {
    case 'bypasspermissions':
      return 'permissive';
    case 'acceptedits':
    case 'auto':
      return 'readonly_auto';
    case 'plan':
    case 'default':
    default:
      return 'strict';
  }
}

/**
 * 从渠道配置解析 Bot 运行时档案。
 *
 * @param config 渠道配置（只读 custom 字段，其余字段由调用方按需使用）
 * @param agentPermissionMode 已绑定 Agent 的权限档位（未绑定时传 undefined）
 */
export function resolveBotRuntimeProfile(
  config: unknown,
  agentPermissionMode?: unknown,
): BotRuntimeProfile {
  const profile = createEmptyBotRuntimeProfile();
  const custom = obj(obj(config).custom);
  const rawMeta = str(custom.bot_meta);
  if (!rawMeta) {
    // info 无 bot_meta 的历史配置：仅按 Agent 档位给策略，其余走渠道默认
    profile.policy = agentPermissionMode === undefined ? null : mapAgentPermissionToChannelPolicy(agentPermissionMode);
    return profile;
  }

  let meta: Record<string, unknown>;
  try {
    meta = obj(JSON.parse(rawMeta));
  } catch {
    // info 元数据损坏时不阻断消息处理，按无自定义配置降级
    meta = {};
  }

  profile.systemPrompt = str(meta.systemPrompt) ?? '';
  profile.skills = parseSkills(meta.skills);
  profile.skillSlugs = profile.skills
    .map((skill) => skill.slug)
    .filter((slug): slug is string => Boolean(slug));
  profile.defaultWorkspaceRoot = str(meta.defaultWorkspaceRoot) ?? '';
  profile.workspaceRoots = strList(meta.workspaceRoots);
  profile.allowedUserIds = strList(meta.allowed_user_ids);
  profile.model = str(meta.model) ?? '';
  profile.agentId = str(meta.agentId) ?? '';
  profile.policy =
    agentPermissionMode === undefined
      ? null
      : mapAgentPermissionToChannelPolicy(agentPermissionMode);
  profile.orchestrationEnabled = meta.orchestrationEnabled !== false;
  profile.supervisorWorkspaceRoot = str(meta.supervisorWorkspaceRoot) ?? '';
  profile.orchestrationWaitSeconds = readClampedNumber(
    meta.orchestrationWaitSeconds,
    30,
    0,
    300,
  );
  profile.orchestrationTaskTimeoutMs = readClampedNumber(
    meta.orchestrationTaskTimeoutMs,
    30 * 60 * 1000,
    60 * 1000,
    24 * 60 * 60 * 1000,
  );
  profile.ownerIds = strList(meta.ownerIds);

  return profile;
}

/**
 * 入站用户白名单判定。
 * 白名单为空表示不限制（放行）；非空时按外部用户 id 精确匹配。
 */
export function isUserAllowedByBotProfile(
  profile: BotRuntimeProfile,
  externalUserId: string | undefined,
): boolean {
  if (profile.allowedUserIds.length === 0) {
    return true;
  }
  const id = (externalUserId ?? '').trim();
  if (id === '') {
    return false;
  }
  return profile.allowedUserIds.includes(id);
}

/**
 * 生成技能提示词片段（与 skillLoader 的组装口径一致：标题 + 说明 + 正文）。
 * 无启用技能时返回空串，调用方据此跳过拼接。
 */
export function buildBotSkillsPromptFragment(
  skills: BotRuntimeSkill[],
): string {
  const usable = skills.filter((skill) => Boolean(skill.content));
  if (usable.length === 0) {
    return '';
  }
  const blocks = usable.map((skill) => {
    const title = (skill.name ?? skill.slug ?? '').trim() || '未命名技能';
    const description = (skill.description ?? '').trim();
    const header = description ? `## ${title} — ${description}` : `## ${title}`;
    return `${header}\n\n${(skill.content ?? '').trim()}`;
  });
  return ['## 可用技能', '', ...blocks].join('\n');
}

/**
 * 解析 Bot 允许访问的工作目录根列表。
 * 显式白名单优先，其次默认工作目录；均未配置时返回空数组。
 */
export function resolveBotWorkspaceRoots(
  profile: BotRuntimeProfile,
): string[] {
  if (profile.workspaceRoots.length > 0) {
    return [...profile.workspaceRoots];
  }
  return profile.defaultWorkspaceRoot ? [profile.defaultWorkspaceRoot] : [];
}

/**
 * 生成工作目录提示词片段：把允许访问的目录告知模型。
 * 便于无头会话在多工作区场景下选对根目录。无配置时返回空串。
 */
export function buildBotWorkspacePromptFragment(
  profile: BotRuntimeProfile,
): string {
  const roots = resolveBotWorkspaceRoots(profile);
  if (roots.length === 0) {
    return '';
  }
  const lines = roots.map((root) => `- ${root}`).join('\n');
  return ['## 工作目录', '', '你只能在以下目录范围内读写文件：', '', lines].join('\n');
}

/**
 * 判断当前用户是否可使用私聊工作区编排。
 * 编排要求显式 owner 或用户白名单；两者都为空时关闭，避免开放私聊直接操作工作区。
 */
export function isOrchestrationUserAllowed(
  profile: BotRuntimeProfile,
  externalUserId: string | undefined,
): boolean {
  if (!profile.orchestrationEnabled) {
    return false;
  }
  const userId = (externalUserId ?? '').trim();
  if (!userId) {
    return false;
  }
  if (profile.ownerIds.includes(userId)) {
    return true;
  }
  return profile.allowedUserIds.length > 0 && profile.allowedUserIds.includes(userId);
}

/** 生成私聊工作区编排提示词片段 */
export function buildBotOrchestrationPromptFragment(): string {
  return [
    '## 私聊工作区编排',
    '',
    '你可以在当前私聊中使用工作区编排工具：workspace_list、thread_list、thread_read、thread_create、thread_send、task_status、task_cancel。',
    '你自己只在自己的控制室工作区读写文件；目标工作区通过目标会话推进，不直接跨工作区读写文件。',
    '多个候选线程时先列出候选让用户选择；没有候选时才新建线程。',
    '群聊与频道不可使用这些工具。',
  ].join('\n');
}
