/**
 * blobBroker/references 测试 — 图片收集与外链改写、非图片内容不动。
 */

import type { ModelMessage } from 'ai';
import {
	applyMessageImageReferences,
	collectMessageImages,
} from '../references';
import { hashImageBytes } from '../media';

/** 测试图片 base64（hello） */
const IMAGE_BASE64 = Buffer.from('hello').toString('base64');

/** 测试 data URL */
const IMAGE_DATA_URL = `data:image/png;base64,${IMAGE_BASE64}`;

/** 构造用户图片消息 */
function userImageMessage(): ModelMessage {
	return {
		role: 'user',
		content: [
			{ type: 'text', text: '看图' },
			{ type: 'image', image: IMAGE_DATA_URL, mediaType: 'image/png' },
			{ type: 'file', data: 'not-an-image', mediaType: 'text/plain' },
		],
	} as ModelMessage;
}

describe('blobBroker references', () => {
	it('收集 user/assistant/tool 三类图片并忽略非图片', () => {
		const messages: ModelMessage[] = [
			userImageMessage(),
			{
				role: 'assistant',
				content: [
					{ type: 'file', data: IMAGE_DATA_URL, mediaType: 'image/png' },
					{ type: 'file', data: 'text', mediaType: 'text/plain' },
				],
			} as ModelMessage,
			{
				role: 'tool',
				content: [
					{
						type: 'tool-result',
						toolCallId: 'call-1',
						toolName: 'view_image',
						output: {
							type: 'content',
							value: [
								{ type: 'media', data: IMAGE_BASE64, mediaType: 'image/png' },
								{ type: 'text', text: '结果' },
							],
						},
					},
				],
			} as ModelMessage,
		];
		const images = collectMessageImages(messages);
		expect(images).toHaveLength(3);
		expect(images.every((image) => image.hash === hashImageBytes(Buffer.from('hello')))).toBe(true);
	});

	it('按内容哈希把图片改写为 URL 引用', () => {
		const messages: ModelMessage[] = [userImageMessage()];
		const hash = hashImageBytes(Buffer.from('hello'));
		const rewritten = applyMessageImageReferences(
			messages,
			new Map([[hash, { source: 'self-hosted' as const, url: 'https://cdn.example/a.png' }]]),
		);
		const content = rewritten[0].content as Array<Record<string, unknown>>;
		expect(content[1]).toMatchObject({
			type: 'image',
			image: 'https://cdn.example/a.png',
			mediaType: 'image/png',
		});
		const original = messages[0].content as Array<Record<string, unknown>>;
		expect(original[1].image).toBe(IMAGE_DATA_URL);
	});

	it('tool-result 媒体块改写为 image-url', () => {
		const messages: ModelMessage[] = [
			{
				role: 'tool',
				content: [
					{
						type: 'tool-result',
						toolCallId: 'call-1',
						toolName: 'screenshot',
						output: {
							type: 'content',
							value: [{ type: 'media', data: IMAGE_BASE64, mediaType: 'image/png' }],
						},
					},
				],
			} as ModelMessage,
		];
		const hash = hashImageBytes(Buffer.from('hello'));
		const rewritten = applyMessageImageReferences(
			messages,
			new Map([[hash, { source: 'anonymous' as const, url: 'https://0x0.st/a.png' }]]),
		);
		const part = (rewritten[0].content as Array<Record<string, unknown>>)[0];
		const output = part.output as { value: Array<Record<string, unknown>> };
		expect(output.value[0]).toEqual({
			type: 'image-url',
			url: 'https://0x0.st/a.png',
		});
	});

	it('无引用映射时保持原数组', () => {
		const messages: ModelMessage[] = [userImageMessage()];
		const rewritten = applyMessageImageReferences(messages, new Map());
		expect(rewritten).toBe(messages);
	});
});
