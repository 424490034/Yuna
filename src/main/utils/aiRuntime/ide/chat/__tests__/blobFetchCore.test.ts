/**
 * blobFetchCore 测试 — lazy fetcher 与失败回退、发送路径引用还原（TDD，WS-AB AB4/AB6）。
 *
 * 覆盖：blob 引用取回真实内容、失败回退 inline、不可恢复报可操作错误、
 * 发送体中 user 图片 / assistant file / tool-result media 三类位置的引用还原。
 */
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import type { ModelMessage } from 'ai';

import { BLOB_STORE_DIR_NAME, BlobRegistry } from '../blobRegistryCore';
import {
	BlobFetchError,
	makeDataUrl,
	resolveBlobRefsInMessages,
	resolveImageSourceData,
} from '../blobFetchCore';

/** 每例独立的临时目录 */
let root: string;

beforeEach(() => {
	root = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-blob-fetch-'));
});

afterEach(() => {
	fs.rmSync(root, { recursive: true, force: true });
});

/** 构造 registry 并写入一段 base64 内容，返回 registry 与引用 */
function makeFixture(seed: string): { registry: BlobRegistry; ref: string; base64: string } {
	const registry = new BlobRegistry({ dir: path.join(root, BLOB_STORE_DIR_NAME) });
	const base64 = Buffer.from(`image-${seed}`, 'utf8').toString('base64');
	const put = registry.putBase64(base64);
	if (!put) {
		throw new Error('fixture put failed');
	}
	return { registry, ref: put.ref, base64 };
}

describe('resolveImageSourceData（AB4）', () => {
	it('blob 引用取回真实 base64 内容', () => {
		const { registry, ref, base64 } = makeFixture('ok');
		const result = resolveImageSourceData({ registry, data: ref, mimeType: 'image/png' });
		expect(result.from).toBe('blob');
		expect(result.base64).toBe(base64);
		expect(result.mediaType).toBe('image/png');
	});

	it('非引用内容原样透传（from=inline）', () => {
		const { registry } = makeFixture('pass');
		const raw = 'RAWBASE64==';
		const result = resolveImageSourceData({ registry, data: raw, mimeType: 'image/png' });
		expect(result.from).toBe('inline');
		expect(result.base64).toBe(raw);
	});

	it('data URL 透传时保持原文', () => {
		const { registry } = makeFixture('url');
		const dataUrl = 'data:image/jpeg;base64,BBBB';
		const result = resolveImageSourceData({ registry, data: dataUrl, mimeType: '' });
		expect(result.from).toBe('inline');
		expect(result.base64).toBe(dataUrl);
	});

	it('取回失败回退调用方仍持有的 inline base64', () => {
		const { registry, ref } = makeFixture('fallback');
		registry.delete(ref.replace('blob://', ''));
		const held = 'HELDINLINE==';
		const result = resolveImageSourceData({
			registry,
			data: ref,
			mimeType: 'image/png',
			inlineFallback: held,
		});
		expect(result.from).toBe('inline-fallback');
		expect(result.base64).toBe(held);
	});

	it('取回失败且无 inline 兜底时抛可操作错误（不静默）', () => {
		const { registry, ref } = makeFixture('error');
		registry.delete(ref.replace('blob://', ''));
		expect(() => resolveImageSourceData({ registry, data: ref, mimeType: 'image/png' })).toThrow(
			BlobFetchError,
		);
	});

	it('错误信息包含引用哈希与可操作指引', () => {
		const { registry, ref } = makeFixture('msg');
		registry.delete(ref.replace('blob://', ''));
		try {
			resolveImageSourceData({ registry, data: ref, mimeType: 'image/png' });
			throw new Error('should not reach');
		} catch (error) {
			expect(error).toBeInstanceOf(BlobFetchError);
			const message = (error as BlobFetchError).message;
			expect(message).toContain(ref.replace('blob://', '').slice(0, 8));
			expect(message.length).toBeGreaterThan(10);
		}
	});
});

describe('resolveBlobRefsInMessages（AB6 发送路径装配）', () => {
	it('user 图片 part 中的引用还原为真实 data URL 内容', () => {
		const { registry, ref, base64 } = makeFixture('user');
		const messages: ModelMessage[] = [
			{
				role: 'user',
				content: [
					{ type: 'text', text: '看图' },
					{ type: 'image', image: ref, mediaType: 'image/png' },
				],
			},
		];
		const resolved = resolveBlobRefsInMessages(messages, { registry });
		const parts = resolved[0].content as Array<{ type: string; image?: string }>;
		expect(parts[1].image).toBe(makeDataUrl(base64, 'image/png'));
		expect(parts[0]).toEqual({ type: 'text', text: '看图' });
	});

	it('tool-result content media 中的引用还原为真实 base64', () => {
		const { registry, ref, base64 } = makeFixture('tool');
		const messages: ModelMessage[] = [
			{
				role: 'tool',
				content: [
					{
						type: 'tool-result',
						toolCallId: 't1',
						toolName: 'shot',
						output: {
							type: 'content',
							value: [
								{ type: 'text', text: '截图' },
								{ type: 'media', data: ref, mediaType: 'image/png' },
							],
						},
					},
				],
			},
		];
		const resolved = resolveBlobRefsInMessages(messages, { registry });
		const part = (resolved[0].content as Array<Record<string, unknown>>)[0];
		const output = part.output as { type: string; value: Array<Record<string, unknown>> };
		expect(output.value[1].data).toBe(base64);
	});

	it('assistant file part（图片）中的引用还原为真实 data URL', () => {
		const { registry, ref, base64 } = makeFixture('file');
		const messages: ModelMessage[] = [
			{
				role: 'assistant',
				content: [{ type: 'file', data: ref, mediaType: 'image/png' }],
			},
		];
		const resolved = resolveBlobRefsInMessages(messages, { registry });
		const part = resolved[0].content as Array<Record<string, unknown>>;
		expect(part[0].data).toBe(makeDataUrl(base64, 'image/png'));
	});

	it('无引用时原样返回同一数组（结构共享，字节不变）', () => {
		const { registry } = makeFixture('noop');
		const messages: ModelMessage[] = [
			{ role: 'user', content: '纯文本消息' },
			{
				role: 'user',
				content: [{ type: 'text', text: 'a' }, { type: 'image', image: 'data:image/png;base64,CCCC' }],
			},
		];
		const resolved = resolveBlobRefsInMessages(messages, { registry });
		expect(resolved).toBe(messages);
	});

	it('解析失败且回退成功时按回退内容发送', () => {
		const { registry, ref } = makeFixture('replay-fallback');
		registry.delete(ref.replace('blob://', ''));
		const messages: ModelMessage[] = [
			{
				role: 'user',
				content: [{ type: 'image', image: ref, mediaType: 'image/png' }],
			},
		];
		const resolved = resolveBlobRefsInMessages(messages, {
			registry,
			inlineFallbackOf: () => 'FALLBACK==',
		});
		const parts = resolved[0].content as Array<{ type: string; image?: string }>;
		expect(parts[0].image).toBe(makeDataUrl('FALLBACK==', 'image/png'));
	});

	it('解析失败且无回退时保留占位文本块（不静默发引用）', () => {
		const { registry, ref } = makeFixture('replay-error');
		registry.delete(ref.replace('blob://', ''));
		const messages: ModelMessage[] = [
			{
				role: 'user',
				content: [
					{ type: 'text', text: '前文' },
					{ type: 'image', image: ref, mediaType: 'image/png' },
				],
			},
		];
		const resolved = resolveBlobRefsInMessages(messages, { registry });
		const parts = resolved[0].content as Array<{ type: string; text?: string; image?: string }>;
		expect(parts).toHaveLength(2);
		expect(parts[1].type).toBe('text');
		expect(parts[1].text).toContain('图片内容已过期');
	});
});
