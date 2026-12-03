/**
 * 斜杠命令注册表（冲突检测）
 *
 * 口径：
 * - 命令名归一化：去首尾空白、去前导 `/`、转小写；
 * - 同名命令来自不同来源 → 冲突：保留先注册者并报告冲突，不静默覆盖；
 * - 同名同来源 → 视为更新（允许覆盖）。
 */

import type { YunaBuiltinSlashCommandSubcommand } from '../../../../../shared/ai/agentSlashCommands';

/** 斜杠命令 */
export interface SlashCommandDefinition {
  /** 命令名（可带前导 `/`） */
  name: string;
  /** 描述 */
  description?: string;
  /** 参数提示（无子命令时展示） */
  inlineHint?: string;
  /** 子命令清单（补全与帮助展示） */
  subcommands?: readonly YunaBuiltinSlashCommandSubcommand[];
  /** 是否接受参数；显式 false 时带参调用被拒绝 */
  allowArgs?: boolean;
  /** 裸命令是否可直接提交；为 true 时空前缀不自动弹出子命令补全 */
  subcommandOptional?: boolean;
  /** 来源（内置 / 插件 / 用户等） */
  source?: string;
  /** 处理器（不参与比较） */
  handler?: unknown;
}

/** 注册结论 */
export interface RegisterResult {
  /** 是否注册成功 */
  ok: boolean;
  /** 冲突信息（失败时有效） */
  conflict?: {
    /** 归一化名称 */
    name: string;
    /** 已存在的来源 */
    existingSource: string;
    /** 本次来源 */
    incomingSource: string;
  };
}

/** 命令注册表 */
export interface SlashCommandRegistry {
  /** 注册 */
  register(command: SlashCommandDefinition): RegisterResult;
  /** 注销（仅同来源可注销） */
  unregister(name: string, source?: string): boolean;
  /** 列出（按名称升序） */
  list(): Array<SlashCommandDefinition & { normalizedName: string }>;
  /** 解析 */
  resolve(name: string): SlashCommandDefinition | undefined;
  /** 冲突清单（历史上被拒绝的注册） */
  conflicts(): Array<{ name: string; existingSource: string; incomingSource: string }>;
  /** 清空 */
  clear(): void;
}

/**
 * 归一化命令名
 *
 * @param raw 原始名称
 * @returns 归一化名称（空串表示非法）
 */
export function normalizeCommandName(raw: string): string {
  return raw.trim().replace(/^\/+/, '').toLowerCase();
}

/**
 * 创建命令注册表
 *
 * @returns 注册表实例
 */
export function createSlashCommandRegistry(): SlashCommandRegistry {
  const commands = new Map<string, SlashCommandDefinition>();
  const conflictLog: Array<{ name: string; existingSource: string; incomingSource: string }> = [];

  return {
    /** 注册 */
    register(command: SlashCommandDefinition): RegisterResult {
      const normalizedName = normalizeCommandName(command.name);
      if (!normalizedName) {
        return { ok: false };
      }
      const source = command.source ?? 'user';
      const existing = commands.get(normalizedName);
      if (existing && (existing.source ?? 'user') !== source) {
        const conflict = {
          name: normalizedName,
          existingSource: existing.source ?? 'user',
          incomingSource: source,
        };
        conflictLog.push(conflict);
        return { ok: false, conflict };
      }
      commands.set(normalizedName, { ...command, name: normalizedName, source });
      return { ok: true };
    },
    /** 注销（仅同来源可注销） */
    unregister(name: string, source?: string): boolean {
      const normalizedName = normalizeCommandName(name);
      const existing = commands.get(normalizedName);
      if (!existing) {
        return false;
      }
      if (source && (existing.source ?? 'user') !== source) {
        return false;
      }
      commands.delete(normalizedName);
      return true;
    },
    /** 列出 */
    list(): Array<SlashCommandDefinition & { normalizedName: string }> {
      return [...commands.entries()]
        .map(([normalizedName, command]) => ({ ...command, normalizedName }))
        .sort((left, right) => left.normalizedName.localeCompare(right.normalizedName));
    },
    /** 解析 */
    resolve(name: string): SlashCommandDefinition | undefined {
      return commands.get(normalizeCommandName(name));
    },
    /** 冲突清单 */
    conflicts(): Array<{ name: string; existingSource: string; incomingSource: string }> {
      return [...conflictLog];
    },
    /** 清空 */
    clear(): void {
      commands.clear();
      conflictLog.length = 0;
    },
  };
}
