/**
 * SettingsCompactionThresholdsCard 纯函数模型（按模型压缩阈值覆盖）。
 * 行态构造 / 数字钳制 / 合法条目解析，独立于组件便于单测与复用。
 */
import type { AgentCompactionModelThresholdEntry } from '../../types/agentSettingsTypes';

/** 本地行态（数字以字符串暂存输入半态，保存时统一解析钳制） */
export type ThresholdRow = {
	/** 行稳定 id（列表 key 与增删定位） */
	id: string;
	/** 模型匹配键输入半态 */
	match: string;
	/** 基础窗口（tokens）输入半态（空串 = 未设置） */
	threshold: string;
	/** 固定触发阈值（tokens）输入半态（空串 = 未设置） */
	fixedTokens: string;
};

/** 新行 id（优先 UUID，与工具权限规则同范式） */
export function newRowId(): string {
	return globalThis.crypto?.randomUUID?.() ?? `cmt-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

/** 配置条目 → 本地行态（数字字段空串表示未设置） */
export function rowFromEntry(entry: AgentCompactionModelThresholdEntry, index: number): ThresholdRow {
	return {
		id: `cmt-init-${index}`,
		match: entry.match,
		threshold: entry.threshold !== undefined ? String(entry.threshold) : '',
		fixedTokens: entry.fixedTokens !== undefined ? String(entry.fixedTokens) : '',
	};
}

/** 解析正整数 token 数（空/非法/非正回落 undefined = 未设置；小数向下取整） */
export function parseTokens(raw: string): number | undefined {
	const text = raw.trim();
	if (text.length === 0) {
		return undefined;
	}
	const n = Number(text);
	if (!Number.isFinite(n) || n <= 0) {
		return undefined;
	}
	return Math.floor(n);
}

/** 行 → 合法配置条目（match 非空且两个数字字段至少一个有效；非法行剔除） */
export function toEntry(row: ThresholdRow): AgentCompactionModelThresholdEntry | null {
	const match = row.match.trim();
	const threshold = parseTokens(row.threshold);
	const fixedTokens = parseTokens(row.fixedTokens);
	if (match.length === 0 || (threshold === undefined && fixedTokens === undefined)) {
		return null;
	}
	const entry: AgentCompactionModelThresholdEntry = { match };
	if (threshold !== undefined) {
		entry.threshold = threshold;
	}
	if (fixedTokens !== undefined) {
		entry.fixedTokens = fixedTokens;
	}
	return entry;
}
