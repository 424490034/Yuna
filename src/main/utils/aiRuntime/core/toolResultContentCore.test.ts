import { describe, expect, it } from '@jest/globals';
import {
	projectToolResultOutput,
	resolveToolResultModelOutput,
	TOOL_RESULT_IMAGE_ATTACHED_TEXT,
	TOOL_RESULT_IMAGE_OMITTED_TEXT,
} from './toolResultContentCore';

describe('resolveToolResultModelOutput', () => {
	it('字符串转 text 输出', () => {
		expect(resolveToolResultModelOutput('hello')).toEqual({ type: 'text', value: 'hello' });
	});

	it('多模态 content 形状原样保留，不被 json 包装', () => {
		const output = {
			type: 'content',
			value: [
				{ type: 'text', text: '图片已加载' },
				{ type: 'file-data', data: 'QUJDREVGR0g=QUJDREVGR0g=QUJDREVGR0g=QUJDREVGR0g=QUJDREVGR0g=QUJDREVGR0g=QUJDREVGR0g=QUJDREVGR0g=QUJDREVGR0g=QUJDREVGR0g=', mediaType: 'image/png' },
			],
		};
		const modelOutput = resolveToolResultModelOutput(output);
		expect(modelOutput).toBe(output);
		expect(modelOutput.type).toBe('content');
	});

	it('未知对象降级为 text，不产生对象型输出', () => {
		expect(resolveToolResultModelOutput({ ok: true })).toEqual({
			type: 'text',
			value: '{"ok":true}',
		});
	});
});

describe('多模态工具结果请求投影', () => {
	const contentOutput = resolveToolResultModelOutput({
		type: 'content',
		value: [
			{ type: 'text', text: '图片已加载' },
			{ type: 'file-data', data: 'QUJDREVGR0g=QUJDREVGR0g=QUJDREVGR0g=QUJDREVGR0g=QUJDREVGR0g=QUJDREVGR0g=QUJDREVGR0g=QUJDREVGR0g=QUJDREVGR0g=QUJDREVGR0g=', mediaType: 'image/png' },
		],
	});

	it('视觉模型提升图片到后续消息，工具正文不含 base64', () => {
		const projection = projectToolResultOutput(contentOutput, {
			supportsVision: true,
			hoistImages: true,
		});
		expect(projection.images).toHaveLength(1);
		expect(projection.text).toContain(TOOL_RESULT_IMAGE_ATTACHED_TEXT);
		expect(projection.text).not.toContain('QUJDREVGR0g=QUJDREVGR0g=QUJDREVGR0g=QUJDREVGR0g=QUJDREVGR0g=QUJDREVGR0g=QUJDREVGR0g=QUJDREVGR0g=QUJDREVGR0g=QUJDREVGR0g=');
	});

	it('非视觉模型只留省略占位，工具正文不含 base64', () => {
		const projection = projectToolResultOutput(contentOutput, {
			supportsVision: false,
			hoistImages: true,
		});
		expect(projection.images).toHaveLength(0);
		expect(projection.text).toContain(TOOL_RESULT_IMAGE_OMITTED_TEXT);
		expect(projection.text).not.toContain('QUJDREVGR0g=QUJDREVGR0g=QUJDREVGR0g=QUJDREVGR0g=QUJDREVGR0g=QUJDREVGR0g=QUJDREVGR0g=QUJDREVGR0g=QUJDREVGR0g=QUJDREVGR0g=');
	});
});
