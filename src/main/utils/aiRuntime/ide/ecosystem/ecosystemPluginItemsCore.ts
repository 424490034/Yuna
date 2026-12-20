/**
 * ecosystemPluginItemsCore — 插件运行态 → 生态发现条目投影（纯函数）。
 *
 * 口径：
 * - 插件卡片、技能、命令三类贡献分别投影为发现项；
 * - cordis 行包贡献视图无磁盘安装目录，`installDir` / 基目录字段可能为空串，
 *   `??` 不拦空串——投影必须逐级回落，保证每条发现项 path 非空：
 *   发现项 path 参与渲染 key 与跨条目组合键，空串会让多条贡献的 key 退化相同
 *   （React duplicate-key 警告 + 列表复用错乱）。
 */

import type { EcosystemItem } from './ecosystemScanCore';

/** 插件运行态聚合（投影入参的最小形状，取自 pluginRuntimeService 返回结构） */
export interface PluginRuntimeProjectionInput {
  /** 插件卡片（磁盘扫描 + cordis 视图） */
  plugins: ReadonlyArray<{
    /** 插件贡献键（cordis 视图为 `cordis:<pluginId>`） */
    pluginId: string;
    /** 插件展示名 */
    pluginName: string;
    /** 安装目录（cordis 视图为空串） */
    installDir: string;
  }>;
  /** 技能贡献条目 */
  skills: ReadonlyArray<{
    /** 技能名 */
    name: string;
    /** 技能基目录（可能为空串） */
    skillBaseDirAbs?: string;
    /** 插件根目录（可能为空串） */
    pluginRootAbs?: string;
    /** 贡献条目 id（最后回落） */
    id: string;
    /** 描述 */
    description?: string;
    /** 来源插件展示名（版本标注用） */
    pluginSourceName?: string;
  }>;
  /** 命令贡献条目 */
  commands: ReadonlyArray<{
    /** 命令名 */
    name: string;
    /** 插件根目录（可能为空串） */
    pluginRootAbs?: string;
    /** 贡献条目 id（最后回落） */
    id: string;
    /** 描述 */
    description?: string;
  }>;
}

/**
 * 插件运行态投影为发现条目
 *
 * @param runtime 插件运行态聚合
 * @returns 发现条目列表
 */
export function projectPluginRuntimeItems(runtime: PluginRuntimeProjectionInput): EcosystemItem[] {
  const items: EcosystemItem[] = [];
  for (const plugin of runtime.plugins) {
    items.push({
      kind: 'plugin',
      name: plugin.pluginName,
      source: 'plugin',
      // info cordis 视图 installDir 为空串：回落贡献键（`cordis:<pluginId>`）保证 path 非空
      path: plugin.installDir || `cordis:${plugin.pluginId}`,
    });
  }
  for (const skill of runtime.skills) {
    items.push({
      kind: 'skill',
      name: skill.name,
      source: 'plugin',
      provider: 'plugin',
      // info `??` 不拦空串：基目录缺失时空串继续回落贡献条目 id，保证 path 非空
      path: skill.skillBaseDirAbs || skill.pluginRootAbs || skill.id,
      description: skill.description,
      ...(skill.pluginSourceName ? { version: skill.pluginSourceName } : {}),
    });
  }
  for (const command of runtime.commands) {
    items.push({
      kind: 'command',
      name: command.name,
      source: 'plugin',
      // info `??` 不拦空串：根目录缺失时空串继续回落贡献条目 id，保证 path 非空
      path: command.pluginRootAbs || command.id,
      ...(command.description ? { description: command.description } : {}),
    });
  }
  return items;
}
