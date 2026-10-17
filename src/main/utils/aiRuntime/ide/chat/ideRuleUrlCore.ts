/**
 * rule:// 协议 handler：激活规则正文读取（去 frontmatter）。
 *
 * URL 形态：rule://<name>
 * 规则清单来自调用方上下文（ResolveContext.rules，装配侧注入；
 * 候选面 = `.yuna/rules` + 设置域规则），无上下文时回退进程级注册。
 */
import * as fs from 'node:fs/promises';

import type {
	InternalResource,
	InternalUrl,
	ProtocolHandler,
	ResolveContext,
	SchemeHost,
	SchemeSpec,
	UrlRuleMeta,
} from './ideUrlRouterTypes';
import { RULE_PROMPT_DOC } from './ideUrlPromptDocs';

/** 进程级规则注册（装配侧经 setProcessRules 注入；上下文缺省时兜底） */
let processRules: readonly UrlRuleMeta[] = [];

/**
 * 注入进程级规则清单（装配侧每轮装配时调用）。
 * @param rules 规则元数据列表
 */
export function setProcessRules(rules: readonly UrlRuleMeta[]): void {
	processRules = rules;
}

/**
 * 读取进程级规则清单。
 * @returns 规则元数据列表
 */
export function getProcessRules(): readonly UrlRuleMeta[] {
	return processRules;
}

/**
 * 在调用方规则集中按名查找规则。
 * @param url 已解析 URL
 * @param context 调用方上下文
 * @returns 命中规则与全量清单
 */
function lookupRule(
	url: InternalUrl,
	context?: ResolveContext,
): { rule: UrlRuleMeta | undefined; rules: readonly UrlRuleMeta[] } {
	const rules = context?.rules ?? processRules;
	const ruleName = url.rawHost || url.hostname;
	if (!ruleName) {
		throw new Error('rule:// URL requires a rule name: rule://<name>');
	}
	return { rule: rules.find((candidate) => candidate.name === ruleName), rules };
}

/**
 * rule:// 协议 handler。
 * virtual backing：解析内容是去 frontmatter 的规则正文，而非规则文件字节。
 */
export class IdeRuleUrlHandler implements ProtocolHandler {
	readonly scheme = 'rule';
	readonly spec: SchemeSpec = {
		backing: 'virtual',
		selectors: 'lines',
		immutable: true,
		linkable: true,
	};

	/** 文档面：仅在有可寻址规则时广告（规则数为 0 时不广告） */
	promptDoc(host: SchemeHost): string | undefined {
		return host.ruleCount > 0 ? RULE_PROMPT_DOC : undefined;
	}

	/**
	 * 解析规则正文（原样返回 rule.content——装配侧已剥 frontmatter）。
	 * @param url 已解析 URL
	 * @param context 调用方上下文
	 * @returns 资源
	 */
	async resolve(url: InternalUrl, context?: ResolveContext): Promise<InternalResource> {
		const { rule, rules } = lookupRule(url, context);
		if (!rule) {
			const ruleName = url.rawHost || url.hostname;
			const available = rules.map((candidate) => candidate.name);
			const availableStr = available.length > 0 ? available.join(', ') : 'none';
			throw new Error(`Unknown rule: ${ruleName}\nAvailable: ${availableStr}`);
		}
		return {
			url: url.href,
			content: rule.content,
			contentType: 'text/markdown',
			size: Buffer.byteLength(rule.content, 'utf-8'),
			sourcePath: rule.filePath,
			notes: [],
		};
	}

	/**
	 * 定位规则源文件（含 frontmatter 原文）；未知规则或无源文件返回 null。
	 * @param url 已解析 URL
	 * @param context 调用方上下文
	 * @returns 源文件路径；未命中 null
	 */
	async locate(url: InternalUrl, context?: ResolveContext): Promise<string | null> {
		const { rule } = lookupRule(url, context);
		if (!rule?.filePath) return null;
		try {
			await fs.stat(rule.filePath);
			return rule.filePath;
		} catch (error) {
			if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') return null;
			throw error;
		}
	}

	/**
	 * 规则名补全候选（带描述）。
	 * @param _query 未用查询
	 * @param context 调用方上下文
	 * @returns 候选列表
	 */
	async complete(_query?: string, context?: ResolveContext): Promise<Array<{ value: string; description?: string }>> {
		return (context?.rules ?? processRules).map((rule) => ({
			value: rule.name,
			...(rule.description ? { description: rule.description } : {}),
		}));
	}
}
