/**
 * ide:// 协议 handler：IDE 内置文档（内置提示词语料）读取。
 *
 * URL 形态：
 * - ide://：全部内置文档清单（按分类分组：key + 标题 + 用途）
 * - ide://<key>：单条文档正文（用户覆盖优先于内置文本）
 *
 * 语料源 = 内置提示词目录（resources/builtin-prompts，经 builtinPromptCatalog
 * 扫描；含运行时动态注册条目）。覆盖经设置域 promptCatalog.overrides 解析。
 */
import {
	getBuiltinPrompt,
	listBuiltinPrompts,
	resolvePromptText,
	type PromptOverrideMap,
} from '../prompts/builtinPromptCatalog';
import { getIdeYunaSettingsStore } from './ideYunaSettingsStore';
import { IDE_PROMPT_DOC } from './ideUrlPromptDocs';
import type {
	InternalResource,
	InternalUrl,
	ProtocolHandler,
	ResolveContext,
	SchemeSpec,
} from './ideUrlRouterTypes';

/** 读取设置域中的提示词覆盖映射（形状不符或缺失时 undefined） */
function readPromptOverrides(): PromptOverrideMap | undefined {
	try {
		const raw = getIdeYunaSettingsStore().get('promptCatalog.overrides');
		if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
		return raw as PromptOverrideMap;
	} catch {
		return undefined;
	}
}

/**
 * 渲染内置文档清单（按分类分组；含只读标记与版本）。
 * @returns 清单 markdown
 */
function renderCatalogListing(): string {
	const prompts = listBuiltinPrompts();
	if (prompts.length === 0) {
		return '# IDE 内置文档\n\n（无可读内置文档）\n';
	}
	const byCategory = new Map<string, typeof prompts>();
	for (const prompt of prompts) {
		const list = byCategory.get(prompt.category) ?? [];
		list.push(prompt);
		byCategory.set(prompt.category, list);
	}
	const lines: string[] = [`# IDE 内置文档（${prompts.length} 篇）`, ''];
	for (const [category, list] of [...byCategory.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
		lines.push(`## ${category}`);
		for (const prompt of list) {
			const flags = prompt.readonly ? '（只读）' : '';
			lines.push(`- ide://${prompt.key}${flags} — ${prompt.title}：${prompt.description}`);
		}
		lines.push('');
	}
	lines.push(`读取：read ide://<key>（如 read ide://${prompts[0].key}）。`);
	return lines.join('\n');
}

/**
 * ide:// 协议 handler（内置文档；原 omp:// 的 yuna 对等实现）。
 */
export class IdeBuiltinDocsUrlHandler implements ProtocolHandler {
	readonly scheme = 'ide';
	readonly spec: SchemeSpec = {
		backing: 'virtual',
		selectors: 'lines',
		// info 内容随用户覆盖可变（覆盖变更后重读不同）
		immutable: false,
	};

	/** 文档面：恒广告（内置文档恒存在） */
	promptDoc(): string | undefined {
		return IDE_PROMPT_DOC;
	}

	/**
	 * 解析内置文档：裸 URL 给清单；带 key 给正文（覆盖优先）。
	 * @param url 已解析 URL
	 * @param _context 未用上下文（语料为进程级注册）
	 * @returns 资源
	 */
	async resolve(url: InternalUrl, _context?: ResolveContext): Promise<InternalResource> {
		const key = url.rawHost || url.hostname;
		// info 裸 ide://：全量清单
		if (!key) {
			const content = renderCatalogListing();
			return { url: url.href, content, contentType: 'text/markdown', immutable: false };
		}
		const def = getBuiltinPrompt(key);
		if (!def) {
			const available = listBuiltinPrompts().map((prompt) => prompt.key);
			const similar = available.filter((candidate) => candidate.includes(key) || key.includes(candidate.split('.').pop() ?? ''));
			const hint = similar.length > 0 ? `\n相似：${similar.slice(0, 8).join(', ')}` : '';
			throw new Error(`Unknown builtin doc: ${key}${hint}\nRead ide:// for the full catalog.`);
		}
		const resolved = resolvePromptText(key, readPromptOverrides());
		const header = [
			`# ${def.key} — ${def.title}`,
			`category: ${def.category} · version: ${def.version}${def.readonly ? ' · 只读' : ''}`,
			resolved?.overridden ? '（用户覆盖生效）' : '',
			resolved?.stale ? '（覆盖基于旧版内置文本）' : '',
		]
			.filter(Boolean)
			.join('\n');
		const content = `${header}\n\n${resolved?.text ?? def.defaultText}\n`;
		return {
			url: url.href,
			content,
			contentType: 'text/markdown',
			size: Buffer.byteLength(content, 'utf-8'),
			immutable: false,
		};
	}

	/**
	 * 文档 key 补全候选（带标题）。
	 * @param _query 未用查询
	 * @param _context 未用上下文
	 * @returns 候选列表
	 */
	async complete(_query?: string, _context?: ResolveContext): Promise<Array<{ value: string; description?: string }>> {
		return listBuiltinPrompts().map((prompt) => ({
			value: prompt.key,
			description: prompt.title,
		}));
	}
}
