/**
 * pluginCore — IDE 插件容器纯逻辑（清单解析 + 运行态聚合）
 *
 * 无 Electron/Node 依赖（fs 操作由调用方注入），供 pluginRpc 落地与单测使用。
 * 插件容器格式：
 *   <pluginsRoot>/<pluginDir>/async.plugin.json
 *     { id?, name, version?, description?, contribution?: { skillsDir?, commands?[] } }
 *   skills/<slug>/SKILL.md   （skillsDir 可自定义，默认 skills）
 *   commands 亦支持目录约定：<pluginDir>/commands/<name>.md
 */

/** 插件清单（宽松解析，缺字段兜底） */
export interface YunaPluginManifest {
  /** 插件 id（缺省取目录名） */
  id?: string;
  /** 插件名（必填，缺失视为非法清单） */
  name?: string;
  /** 版本 */
  version?: string;
  /** 描述 */
  description?: string;
  /** 贡献声明 */
  contribution?: {
    /** 技能目录名（默认 skills） */
    skillsDir?: string;
    /** 内联命令声明 */
    commands?: Array<{
      name?: string;
      description?: string;
      slash?: string;
      body?: string;
    }>;
    /** 工具声明（JSON Schema + 脚本/MCP 执行入口） */
    tools?: unknown[];
    /** 钩子声明（映射 hooksService 事件） */
    hooks?: unknown[];
    /** 设置声明（映射设置注册表条目） */
    settings?: unknown[];
  };
}

/** 清单解析结果 */
export interface ParsedPluginManifest {
  /** 解析成功 */
  ok: boolean;
  /** 错误信息（ok=false 时有值） */
  error?: string;
  /** 规范化插件 id（=manifest.id || 目录名） */
  pluginId: string;
  /** 插件名 */
  name: string;
  version: string | null;
  description: string | null;
  /** 技能目录名 */
  skillsDir: string;
  /** 规范化命令列表 */
  commands: Array<{ id: string; name: string; description: string; slash: string; body: string }>;
  /** 原始贡献声明（供扩展贡献解析：工具/钩子/设置） */
  contribution?: Record<string, unknown>;
}

/** 命令 slash 缺省转换（name → /name） */
function toSlash(name: string): string {
  return name.startsWith('/') ? name : `/${name}`;
}

/**
 * 解析插件清单 JSON 文本
 * @param dirName 插件目录名（id 兜底）
 * @param raw JSON 文本
 */
export function parsePluginManifest(dirName: string, raw: string): ParsedPluginManifest {
  let manifest: YunaPluginManifest;
  try {
    manifest = JSON.parse(raw) as YunaPluginManifest;
  } catch (err) {
    return {
      ok: false,
      error: `invalid-json: ${err instanceof Error ? err.message : String(err)}`,
      pluginId: dirName,
      name: dirName,
      version: null,
      description: null,
      skillsDir: 'skills',
      commands: [],
    };
  }
  if (!manifest || typeof manifest !== 'object') {
    return { ok: false, error: 'manifest-not-object', pluginId: dirName, name: dirName, version: null, description: null, skillsDir: 'skills', commands: [] };
  }
  const name = typeof manifest.name === 'string' && manifest.name.trim() ? manifest.name.trim() : dirName;
  const commands: ParsedPluginManifest['commands'] = [];
  const inlineCommands = manifest.contribution?.commands;
  if (Array.isArray(inlineCommands)) {
    for (const cmd of inlineCommands) {
      if (!cmd || typeof cmd !== 'object') continue;
      const cmdName = typeof cmd.name === 'string' && cmd.name.trim() ? cmd.name.trim() : '';
      const body = typeof cmd.body === 'string' ? cmd.body : '';
      if (!cmdName || !body) continue;
      commands.push({
        id: `${dirName}:${cmdName}`,
        name: cmdName,
        description: typeof cmd.description === 'string' ? cmd.description : '',
        slash: toSlash(typeof cmd.slash === 'string' && cmd.slash ? cmd.slash : cmdName),
        body,
      });
    }
  }
  // info 原始贡献声明透传给扩展解析器（工具/钩子/设置）
  const contributionRaw =
    manifest.contribution && typeof manifest.contribution === 'object' && !Array.isArray(manifest.contribution)
      ? (manifest.contribution as Record<string, unknown>)
      : undefined;
  return {
    ok: true,
    pluginId: typeof manifest.id === 'string' && manifest.id.trim() ? manifest.id.trim() : dirName,
    name,
    version: typeof manifest.version === 'string' ? manifest.version : null,
    description: typeof manifest.description === 'string' ? manifest.description : null,
    skillsDir:
      typeof manifest.contribution?.skillsDir === 'string' && manifest.contribution.skillsDir.trim()
        ? manifest.contribution.skillsDir.trim()
        : 'skills',
    commands,
    ...(contributionRaw ? { contribution: contributionRaw } : {}),
  };
}

/** 运行态贡献聚合输入（调用方从磁盘扫描后传入） */
export interface RuntimeContributionInput {
  pluginId: string;
  pluginName: string;
  installDir: string;
  scope: 'user' | 'project';
  skills: Array<Record<string, unknown>>;
  commands: Array<Record<string, unknown>>;
  mcpServers: Array<Record<string, unknown>>;
}

/**
 * 聚合运行态（展开 per-plugin 贡献为扁平列表）
 * 渲染层 PluginRuntimeState 契约：{plugins[], skills[], commands[], mcpServers[]}
 */
export function aggregateRuntimeState(inputs: RuntimeContributionInput[]): {
  plugins: RuntimeContributionInput[];
  skills: Array<Record<string, unknown>>;
  commands: Array<Record<string, unknown>>;
  mcpServers: Array<Record<string, unknown>>;
} {
  const skills: Array<Record<string, unknown>> = [];
  const commands: Array<Record<string, unknown>> = [];
  const mcpServers: Array<Record<string, unknown>> = [];
  for (const input of inputs) {
    skills.push(...input.skills);
    commands.push(...input.commands);
    mcpServers.push(...input.mcpServers);
  }
  return { plugins: inputs, skills, commands, mcpServers };
}
