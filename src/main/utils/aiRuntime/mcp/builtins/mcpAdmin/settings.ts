// info MCP 自主安装设置读写
// info 复用内置 MCP 全局设置（builtinSettings.mcpAdmin），供设置页路由读取与更新
// info 写入前统一归一白名单（去空白、去空项、去重），并复用内置设置的 schema 校验

import { z } from 'zod';
import {
  getBuiltinMcpSettings,
  updateBuiltinMcpSettings,
  type McpAdminBuiltinSettings,
} from '../builtinSettings';

// info 白名单归一：去除首尾空白、忽略空项、按首次出现去重并保持顺序
export function normalizeWhitelistEntries(entries: readonly string[]): string[] {
  const result: string[] = [];
  const seen = new Set<string>();
  for (const entry of entries) {
    const trimmed = entry.trim();
    if (!trimmed || seen.has(trimmed)) {
      continue;
    }
    seen.add(trimmed);
    result.push(trimmed);
  }
  return result;
}

// info 入参 schema：要求完整设置对象，拒绝未知字段与错误类型
const mcpAdminSettingsInputSchema = z
  .object({
    enabled: z.boolean(),
    whitelist: z
      .object({
        packages: z.array(z.string()),
        urls: z.array(z.string()),
        commands: z.array(z.string()),
      })
      .strict(),
  })
  .strict();

// info 读取自主安装设置（默认关闭、空白名单）
export function readMcpAdminSettings(): McpAdminBuiltinSettings {
  return getBuiltinMcpSettings().mcpAdmin;
}

// info 更新自主安装设置：校验入参 → 归一白名单 → 持久化并返回最终值
export function updateMcpAdminSettings(input: unknown): McpAdminBuiltinSettings {
  const parsed = mcpAdminSettingsInputSchema.safeParse(input);
  if (!parsed.success) {
    const message = parsed.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`模型自主安装设置参数非法: ${message}`);
  }
  const normalized: McpAdminBuiltinSettings = {
    enabled: parsed.data.enabled,
    whitelist: {
      packages: normalizeWhitelistEntries(parsed.data.whitelist.packages),
      urls: normalizeWhitelistEntries(parsed.data.whitelist.urls),
      commands: normalizeWhitelistEntries(parsed.data.whitelist.commands),
    },
  };
  const updated = updateBuiltinMcpSettings({ mcpAdmin: normalized });
  return updated.mcpAdmin;
}
