// info 检查：opencode 引导健康（plugin 段旧插件拖慢 2.x 后端引导 + npx 下载型 MCP 冷启动风险）
// info 修复项：备份后移除 plugin 段（可逆，备份文件落盘在配置同目录）

import { promises as fs } from 'node:fs';

import { CodeCli } from '../../../../../shared/types/codeCli';
import {
  readConfigFile,
  getConfigTargetAbsPath,
  writeConfigFiles,
} from '../../../aiRuntime/codeCli/configWriter';
import type { DoctorContext, DoctorFixContext, DoctorProbeOutcome } from '../types';

type OpenCodeBootOutcome = DoctorProbeOutcome<'opencode-boot-health'>;

// info npx 下载型 MCP 数量达到该阈值时提示冷启动风险
const NPX_MCP_HEAVY_THRESHOLD = 3;

// info 从配置对象提取 plugin 条目数量（仅数组形态计数）
function countPlugins(config: Record<string, unknown>): number {
  const plugins = config.plugin;
  return Array.isArray(plugins) ? plugins.length : 0;
}

// info 统计 npx 下载型 local MCP 条目（command 为字符串或 argv 数组两种形态）
function countNpxMcp(config: Record<string, unknown>): number {
  const mcp = config.mcp;
  if (typeof mcp !== 'object' || mcp === null) return 0;
  return Object.values(mcp).filter((entry) => {
    if (typeof entry !== 'object' || entry === null) return false;
    const record = entry as Record<string, unknown>;
    if (record.type !== 'local') return false;
    const command = record.command;
    if (typeof command === 'string') return command.startsWith('npx');
    return Array.isArray(command) && typeof command[0] === 'string' && command[0].startsWith('npx');
  }).length;
}

// info 读取并解析 opencode 配置（文件缺失返回 null；解析失败返回 'invalid' 标记）
async function readOpencodeConfig(): Promise<Record<string, unknown> | null | 'invalid'> {
  const raw = await readConfigFile('opencode-config');
  if (raw === null) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    return typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : 'invalid';
  } catch {
    return 'invalid';
  }
}

async function run(_ctx: DoctorContext): Promise<OpenCodeBootOutcome> {
  const config = await readOpencodeConfig();
  // info 未配置 opencode（未装或未写过配置）不构成问题；配置不可读交由 skip 提示（不属于本检查修复范围）
  if (config === null) return { status: 'pass', devMessage: 'opencode 未配置' };
  if (config === 'invalid') {
    return { status: 'skip', detail: { variant: 'unreadable' }, devMessage: 'opencode 配置解析失败' };
  }
  const pluginCount = countPlugins(config);
  const npxMcpCount = countNpxMcp(config);
  const evidence = [
    { key: 'pluginCount', value: pluginCount, dataClass: 'public' as const },
    ...(Array.isArray(config.plugin)
      ? [{ key: 'plugins', value: config.plugin.map(String).join(', '), dataClass: 'public' as const }]
      : []),
    { key: 'npxMcpCount', value: npxMcpCount, dataClass: 'public' as const },
  ];
  // info 旧插件在 2.x 下逐个 npm 下载且加载失败，单插件可达分钟级，直接拖死后端就绪门
  if (pluginCount > 0) {
    return {
      status: 'warn',
      attribution: 'user-fixable',
      detail: { variant: 'legacy-plugins', params: { pluginCount } },
      actions: [{ kind: 'fix', fixId: 'cleanup-legacy-plugins' }],
      devMessage: `检测到 ${pluginCount} 个 opencode 插件，旧插件可能显著拖慢启动`,
      evidence,
    };
  }
  if (npxMcpCount >= NPX_MCP_HEAVY_THRESHOLD) {
    return {
      status: 'warn',
      attribution: 'user-fixable',
      detail: { variant: 'npx-mcp-heavy', params: { npxMcpCount } },
      actions: [],
      devMessage: `${npxMcpCount} 个 npx 下载型 MCP 会拉长冷启动`,
      evidence,
    };
  }
  return { status: 'pass', devMessage: 'opencode 引导健康', evidence };
}

// info 修复：备份后移除 plugin 段（事务写入，失败自动回滚；原文件保留 .bak-doctor-<时间戳> 副本）
async function cleanupLegacyPlugins(_ctx: DoctorFixContext): Promise<{ status: 'fixed' | 'requires_relaunch' } | { status: 'failed'; message: string }> {
  const config = await readOpencodeConfig();
  if (config === null) return { status: 'failed', message: 'opencode 配置不存在' };
  if (config === 'invalid') return { status: 'failed', message: 'opencode 配置解析失败，请手动处理' };
  if (countPlugins(config) === 0) return { status: 'failed', message: '插件清单已为空，无需清理' };
  const absPath = await getConfigTargetAbsPath('opencode-config');
  const backupPath = `${absPath}.bak-doctor-${Date.now()}`;
  await fs.copyFile(absPath, backupPath);
  // info 回滚备份：写入失败或复验不通过时恢复原文件
  const restore = async (): Promise<boolean> => {
    try {
      await fs.copyFile(backupPath, absPath);
      return true;
    } catch {
      return false;
    }
  };
  const next = { ...config };
  delete next.plugin;
  const write = await writeConfigFiles(CodeCli.OPEN_CODE, [
    { target: 'opencode-config', content: `${JSON.stringify(next, null, 2)}\n` },
  ]);
  if (!write.ok) {
    const restored = await restore();
    return { status: 'failed', message: restored ? write.message : `${write.message}（回滚失败）` };
  }
  // info 写后复验：磁盘确认 plugin 段已移除
  const verify = await readOpencodeConfig();
  if (verify !== null && verify !== 'invalid' && countPlugins(verify) === 0) {
    return { status: 'fixed' };
  }
  const restored = await restore();
  return { status: 'failed', message: restored ? '清理后复验未通过，已回滚' : '清理后复验未通过，回滚失败' };
}

export const opencodeBootHealthCheck = {
  id: 'opencode-boot-health' as const,
  run,
  fixes: { 'cleanup-legacy-plugins': cleanupLegacyPlugins },
};
