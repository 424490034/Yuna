import { IdeAttachmentUrlHandler } from './ideAttachmentUrlCore';
import { parseInternalUrl } from './ideUrlParseCore';
import type { ResolveContext } from './ideUrlRouterTypes';

/** 含两个附件的测试上下文 */
function makeContext(): ResolveContext {
	return {
		attachments: [
			{ uri: 'attachment://1', mimeType: 'image/png', sourcePath: 'D:/img/a.png', label: '截图1' },
			{ uri: 'attachment://2', mimeType: 'image/jpeg', sourcePath: 'D:/img/b.jpg' },
		],
	};
}

describe('attachment:// handler', () => {
	const handler = new IdeAttachmentUrlHandler();

	it('spec：file backing + 不可选择器 + 不可变 + imageQuestion 声明', () => {
		expect(handler.spec.backing).toBe('file');
		expect(handler.spec.selectors).toBe('none');
		expect(handler.spec.immutable).toBe(true);
		expect(handler.spec.imageQuestion).toBe(true);
	});

	it('resolve 命中：文本说明（mimeType/标签/源路径）；locate 返回源文件', async () => {
		const context = makeContext();
		const resource = await handler.resolve(parseInternalUrl('attachment://1'), context);
		expect(resource.content).toContain('截图1');
		expect(resource.content).toContain('image/png');
		expect(resource.sourcePath).toBe('D:/img/a.png');
		expect(await handler.locate(parseInternalUrl('attachment://1'), context)).toBe('D:/img/a.png');
		// info 无标签附件用缺省中文标签
		const bare = await handler.resolve(parseInternalUrl('attachment://2'), context);
		expect(bare.content).toContain('会话图片附件');
	});

	it('规范 URI 剥 query/hash：带 query 仍命中同一附件', async () => {
		const context = makeContext();
		const resource = await handler.resolve(parseInternalUrl('attachment://1?x=1#y'), context);
		expect(resource.sourcePath).toBe('D:/img/a.png');
	});

	it('未命中：错误文案列全部可用 URI 并给补救指引', async () => {
		const context: ResolveContext = { attachments: [{ uri: 'attachment://2', mimeType: 'image/jpeg' }] };
		await expect(handler.resolve(parseInternalUrl('attachment://1'), context)).rejects.toThrow(
			`Could not resolve image attachment 'attachment://1'. Available attachment URIs: attachment://2. Use one of the listed attachment URIs, or attach an image first when none are available.`,
		);
	});

	it('无附件列表：可用 URI 为 none 且提示先挂图；locate 未命中返回 null', async () => {
		await expect(handler.resolve(parseInternalUrl('attachment://1'), {})).rejects.toThrow(
			/Available attachment URIs: none.*attach an image first/,
		);
		expect(await handler.locate(parseInternalUrl('attachment://1'), {})).toBeNull();
	});
});
