// info DSH 连接签名 — 捕获构建一个 dsh 连接时消费的全部可协调事实
// info 事实快照 + sha256 签名，用于判定 warm 连接是否需要重建（rebuild）
// info 实时权限门控（permissionMode / disabledTools）不参与 — 经 bridge 热补丁，从不 spawn 冻结
// info 与 claudeCode 的 ConnectionConfigFacts 签名机制语义对齐

import { createHash } from 'crypto';

import type { McpServerConfig } from '../../mcp/types';

// info 递归稳定化：键排序 + 过滤 undefined，保证 JSON 序列化确定
function stableValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stableValue);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>)
      .filter(([, entry]) => entry !== undefined)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, entry]) => [key, stableValue(entry)]),
  );
}

// info DSH 连接事实快照（全部 rebuild 维度字段）
export interface DshConnectionFacts {
  // info 工作目录
  cwd: string;
  // info 模型标识（modelRef）
  model: string;
  // info 系统提示词前缀（截断签名）
  systemPromptPrefix: string;
  // info 技能白名单（排序保证稳定）
  skills: string[];
  // info MCP 服务器定义事实（影响 composition customSkillDirs 与工具桥）
  mcpDefinitionFacts: unknown[];
  // info 环境变量指纹（标识路由/凭据变化）
  envFingerprint: string;
}

// info 无效连接快照错误
export class DshInvalidConnectionSnapshotError extends Error {}

// info 系统提示词签名的最大截取长度
const SYSTEM_PROMPT_SIGNATURE_LIMIT = 100;

// info 从 dsh 连接输入推导连接事实
export function deriveDshConnectionFacts(input: {
  // info 工作目录
  cwd: string;
  // info 模型标识
  model: string;
  // info 系统提示词（可选）
  systemPrompt?: string;
  // info 技能目录白名单
  skills?: string[];
  // info MCP 服务器配置集合
  mcpConfigs?: McpServerConfig[];
  // info 注入 env（含密钥）
  env?: Record<string, string>;
}): DshConnectionFacts {
  return {
    cwd: input.cwd,
    model: input.model,
    systemPromptPrefix: (input.systemPrompt ?? '').slice(0, SYSTEM_PROMPT_SIGNATURE_LIMIT),
    skills: [...(input.skills ?? [])].sort(),
    mcpDefinitionFacts: extractMcpDefinitionFacts(input.mcpConfigs),
    envFingerprint: computeEnvFingerprint(input.env),
  };
}

// info 从 MCP 配置集合提取定义事实（按键排序，仅读取形状不建连接）
function extractMcpDefinitionFacts(mcpConfigs?: McpServerConfig[]): unknown[] {
  if (!mcpConfigs || mcpConfigs.length === 0) return [];
  return [...mcpConfigs]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((config) => ({
      mcpId: config.name,
      config: {
        type: 'inMemory' as const,
        toolNames: [
          ...config.autoApproveTools,
          ...config.disabledTools,
          ...config.disabledAutoApproveTools,
        ].sort(),
      },
    }));
}

// info 计算环境变量指纹（键值排序后哈希）
function computeEnvFingerprint(env?: Record<string, string>): string {
  if (!env || Object.keys(env).length === 0) return 'none';
  return createHash('sha256').update(JSON.stringify(stableValue(env))).digest('hex');
}

// info 计算连接事实签名
export function computeDshConnectionSignature(facts: DshConnectionFacts): string {
  return createHash('sha256').update(JSON.stringify(stableValue(facts))).digest('hex');
}

// info 比较新旧事实，判定是否需要重建
export function compareDshConnectionFacts(
  previous: DshConnectionFacts | null,
  next: DshConnectionFacts,
): { changed: boolean; requiresRebuild: boolean } {
  if (!previous) return { changed: true, requiresRebuild: true };
  const previousSignature = computeDshConnectionSignature(previous);
  const nextSignature = computeDshConnectionSignature(next);
  const changed = previousSignature !== nextSignature;
  // info 全部字段均为 rebuild 维度（权限等热更新字段不进入本事实）
  return { changed, requiresRebuild: changed };
}
