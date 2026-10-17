import { IdeBuiltinDocsUrlHandler } from './ideBuiltinDocsUrlCore';
import { parseInternalUrl } from './ideUrlParseCore';
import { listBuiltinPrompts } from '../prompts/builtinPromptCatalog';

describe('ide:// 内置文档 handler', () => {
	const handler = new IdeBuiltinDocsUrlHandler();

	it('spec：virtual backing + lines 选择器（内容随覆盖可变）', () => {
		expect(handler.scheme).toBe('ide');
		expect(handler.spec.backing).toBe('virtual');
		expect(handler.spec.selectors).toBe('lines');
		expect(handler.spec.immutable).toBe(false);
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
});