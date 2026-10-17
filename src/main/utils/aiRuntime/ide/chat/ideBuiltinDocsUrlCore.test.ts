import { IdeBuiltinDocsUrlHandler } from './ideBuiltinDocsUrlCore';
import { parseInternalUrl } from './ideUrlParseCore';
import { listBuiltinPrompts } from '../prompts/builtinPromptCatalog';

describe('ide:// 内置文档 handler', () => {
	const handler = new IdeBuiltinDocsUrlHandler();

	it('spec：virtual backing + lines 选择器 + 不可变 + 可链接', () => {
		expect(handler.scheme).toBe('ide');
		expect(handler.spec.backing).toBe('virtual');
		expect(handler.spec.selectors).toBe('lines');
		expect(handler.spec.immutable).toBe(true);
		expect(handler.spec.linkable).toBe(true);
	});

	it('裸 ide:// 给清单（分类分组 + 读取指引）', async () => {
		const resource = await handler.resolve(parseInternalUrl('ide://'));
		expect(resource.contentType).toBe('text/markdown');
		expect(resource.content).toContain('IDE 内置文档');
		const prompts = listBuiltinPrompts();
		if (prompts.length > 0) {
			expect(resource.content).toContain(`ide://${prompts[0].key}`);
			expect(resource.content).toContain('## ');
		}
	});

	it('单条文档给正文（含 header/version）', async () => {
		const prompts = listBuiltinPrompts();
		if (prompts.length === 0) return;
		const key = prompts[0].key;
		const resource = await handler.resolve(parseInternalUrl(`ide://${key}`));
		expect(resource.content).toContain(`# ${key}`);
		expect(resource.content).toContain('category:');
	});

	it('未知 key 报错附相似提示与清单指引', async () => {
		await expect(handler.resolve(parseInternalUrl('ide://no.such.key'))).rejects.toThrow(/Unknown builtin doc/);
	});

	it('complete 返回全部 key 候选', async () => {
		const completions = await handler.complete();
		expect(completions.length).toBe(listBuiltinPrompts().length);
	});

	it('enumerate：根展开全部文档；单文档返回自身（grep/find 支持）', async () => {
		const prompts = listBuiltinPrompts();
		const all = await handler.enumerate(parseInternalUrl('ide://'));
		expect(all.length).toBe(prompts.length);
		if (prompts.length > 0) {
			const single = await handler.enumerate(parseInternalUrl(`ide://${prompts[0].key}`));
			expect(single.length).toBe(1);
			expect(single[0].url).toBe(`ide://${prompts[0].key}`);
		}
	});

	it('locate/locateSync：无内置语料磁盘根 → 恒 null/undefined（接缝保留）', async () => {
		expect(await handler.locate(parseInternalUrl('ide://'))).toBeNull();
		expect(handler.locateSync()).toBeUndefined();
	});
});
