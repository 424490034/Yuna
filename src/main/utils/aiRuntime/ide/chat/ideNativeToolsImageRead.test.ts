/**
 * 原生 read 图片内联测试：
 * 本地可视图 read 应产出 file-data 内容块；超限回退文本；非图片保持文本。
 */
import { describe, expect, it } from '@jest/globals';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';

import { buildIdeNativeToolEntries, type IdeNativeToolOptions } from './ideNativeTools';
import {
	IMAGE_OVERSIZE_TEXT_MARKER,
	VIEW_IMAGE_MAX_BYTES,
} from './viewImageCore';
import { IMAGE_DESCRIPTION_UNAVAILABLE_MARKER } from './imageDescriptionTextCore';
import { IdeToolWorkerClient } from '../../../ai/tools/ide/IdeToolWorkerClient';

/** content 结果形状（断言辅助用的最小结构） */
interface ContentShape {
	type: 'content';
	value: Array<{ type: string; text?: string; data?: string; mediaType?: string }>;
}

/** 复用真实 worker 客户端类型：仅覆写 call/describe 两个入口（测试注入桩） */
class StubNativeWorkerClient extends IdeToolWorkerClient {
	/** 预设 worker 结果 */
	private readonly result: unknown;

	/** 固定返回预设结果的桩客户端 */
	constructor(result: unknown) {
		super();
		this.result = result;
	}

	/** 调用固定返回预设结果 */
	override async call(): Promise<unknown> {
		return this.result;
	}

	/** 描述固定返回静态 schema（read 的 path 参数） */
	override async describe(): Promise<{ description: string; parameters: unknown }> {
		return {
			description: 'read workspace file',
			parameters: z.object({ path: z.string() }),
		};
	}
}

/** 判定为 content 多模态结果并收窄形状 */
function isContentResult(result: unknown): result is ContentShape {
	return (
		typeof result === 'object' &&
		result !== null &&
		'type' in result &&
		result.type === 'content' &&
		'value' in result &&
		Array.isArray(result.value)
	);
}

/** 构建注入桩 worker 的原生 read 工具（workspaceRoot 指向临时目录） */
async function buildReadTool(
	root: string,
	workerResult: unknown,
	extraOptions?: Partial<IdeNativeToolOptions>,
): Promise<Record<string, Awaited<ReturnType<typeof buildIdeNativeToolEntries>>[string]>> {
	return buildIdeNativeToolEntries({
		workspaceRoot: root,
		threadId: 'native-read-image-test',
		client: new StubNativeWorkerClient(workerResult),
		waitApproval: async () => true,
		emitApproval: () => undefined,
		...extraOptions,
	});
}

/** 最小 1x1 PNG 字节（真实图片头尾结构，供内联断言） */
const MIN_PNG = Buffer.from(
	'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
	'base64',
);

/** 最小 1x1 透明 GIF（与 PNG 夹具区分内容哈希，供纯文本描述用例使用） */
const MIN_GIF = Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==', 'base64');

/** 截断 JPEG：有 SOI/APP0 段但缺少 EOI 结束标记 */
const TRUNCATED_JPEG = Buffer.concat([
	Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]),
	Buffer.from([0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00]),
]);

describe('native read 图片内联', () => {
	it('本地图片产出 file-data 内容块（不再仅文本指引）', async () => {
		const root = await fs.mkdtemp(path.join(os.tmpdir(), 'native-read-img-'));
		await fs.writeFile(path.join(root, 'shot.png'), MIN_PNG);
		const entries = await buildReadTool(root, {
			content: [{ type: 'text', text: 'plain-text' }],
		});
		const readTool = entries['read'];
		expect(readTool).toBeDefined();
		const result = await readTool.execute({ path: 'shot.png' });
		if (!isContentResult(result)) {
			throw new Error('图片 read 应返回 content 多模态结果');
		}
		// info 模型输出归一必须保持 content 形状（不得被 SDK 默认 json 包装序列化进工具正文）
		const toModelOutput = (
			readTool as unknown as {
				toModelOutput?: (options: { output: unknown }) => { type?: string };
			}
		).toModelOutput;
		expect(toModelOutput).toBeDefined();
		const modelOutput = toModelOutput?.({ output: result });
		expect(modelOutput?.type).toBe('content');
		const fileData = result.value.filter((block) => block.type === 'file-data');
		expect(fileData).toHaveLength(1);
		expect(fileData[0]?.mediaType).toBe('image/png');
		expect(typeof fileData[0]?.data).toBe('string');
		expect((fileData[0]?.data ?? '').length).toBeGreaterThan(0);
		// info 文本块为加载标注，不再附带 ?q= 问法指引
		const textBlock = result.value.find((block) => block.type === 'text');
		expect(textBlock?.text ?? '').not.toContain('?q=');
		// info 不应再走 worker 文本管道（预设文本未出现）
		expect(JSON.stringify(result)).not.toContain('plain-text');
		await fs.rm(root, { recursive: true, force: true });
	}, 60_000);

	it('超过大小上限的图片回退为文本说明（不抛错不内联）', async () => {
		const root = await fs.mkdtemp(path.join(os.tmpdir(), 'native-read-img-'));
		// info 真实 PNG 签名 + 超限体积（文件头识别按魔数，而非扩展名）
		const bigPng = Buffer.alloc(VIEW_IMAGE_MAX_BYTES + 1, 0);
		MIN_PNG.copy(bigPng, 0);
		await fs.writeFile(path.join(root, 'big.png'), bigPng);
		const entries = await buildReadTool(root, {
			content: [{ type: 'text', text: 'plain-text' }],
		});
		const readTool = entries['read'];
		expect(readTool).toBeDefined();
		const result = await readTool.execute({ path: 'big.png' });
		expect(typeof result).toBe('string');
		const text = String(result);
		expect(text).toContain(IMAGE_OVERSIZE_TEXT_MARKER);
		expect(text).toContain('big.png');
		expect(text).toContain('?q=');
		await fs.rm(root, { recursive: true, force: true });
	});

	it('工作区外图片被白名单拒绝且不内联', async () => {
		const root = await fs.mkdtemp(path.join(os.tmpdir(), 'native-read-img-root-'));
		const outside = await fs.mkdtemp(path.join(os.tmpdir(), 'native-read-img-outside-'));
		const outsideFile = path.join(outside, 'secret.png');
		await fs.writeFile(outsideFile, MIN_PNG);
		const entries = await buildReadTool(root, {
			content: [{ type: 'text', text: 'plain-text' }],
		});
		const readTool = entries['read'];
		expect(readTool).toBeDefined();
		const result = await readTool.execute({ path: outsideFile });
		expect(typeof result).toBe('string');
		expect(String(result)).toContain('outside the workspace');
		expect(isContentResult(result)).toBe(false);
		await fs.rm(root, { recursive: true, force: true });
		await fs.rm(outside, { recursive: true, force: true });
	});

	it('带 ?q= 查询串的本地图片仍按真实文件内联', async () => {
		const root = await fs.mkdtemp(path.join(os.tmpdir(), 'native-read-img-'));
		await fs.writeFile(path.join(root, 'shot.png'), MIN_PNG);
		const entries = await buildReadTool(root, {
			content: [{ type: 'text', text: 'plain-text' }],
		});
		const readTool = entries['read'];
		expect(readTool).toBeDefined();
		const result = await readTool.execute({ path: 'shot.png?q=what is this' });
		expect(isContentResult(result)).toBe(true);
		await fs.rm(root, { recursive: true, force: true });
	});

	it('非图片文件保持原生文本结果', async () => {
		const root = await fs.mkdtemp(path.join(os.tmpdir(), 'native-read-img-'));
		await fs.writeFile(path.join(root, 'notes.txt'), 'hello', 'utf8');
		const entries = await buildReadTool(root, {
			content: [{ type: 'text', text: 'plain-text' }],
		});
		const readTool = entries['read'];
		expect(readTool).toBeDefined();
		const result = await readTool.execute({ path: 'notes.txt' });
		expect(typeof result).toBe('string');
		expect(String(result)).toContain('plain-text');
		await fs.rm(root, { recursive: true, force: true });
	});

	it('纯文本模型读图返回内容寻址描述而非内联图片', async () => {
		const root = await fs.mkdtemp(path.join(os.tmpdir(), 'native-read-img-'));
		await fs.writeFile(path.join(root, 'shot.gif'), MIN_GIF);
		const entries = await buildReadTool(
			root,
			{ content: [{ type: 'text', text: 'plain-text' }] },
			{ imageTextOnly: true, describeImage: async () => '一张截图描述' },
		);
		const readTool = entries['read'];
		expect(readTool).toBeDefined();
		const result = await readTool.execute({ path: 'shot.gif' });
		expect(isContentResult(result)).toBe(false);
		const text = String(result);
		expect(text).toContain('一张截图描述');
		expect(text).not.toContain(IMAGE_DESCRIPTION_UNAVAILABLE_MARKER);
		await fs.rm(root, { recursive: true, force: true });
	});

	it('截断 JPEG 明确拒绝而不内联', async () => {
		const root = await fs.mkdtemp(path.join(os.tmpdir(), 'native-read-img-'));
		await fs.writeFile(path.join(root, 'broken.jpg'), TRUNCATED_JPEG);
		const entries = await buildReadTool(root, {
			content: [{ type: 'text', text: 'plain-text' }],
		});
		const readTool = entries['read'];
		expect(readTool).toBeDefined();
		const result = await readTool.execute({ path: 'broken.jpg' });
		expect(isContentResult(result)).toBe(false);
		const text = String(result);
		expect(text).toContain('error');
		expect(text).toContain('truncated_jpeg');
		await fs.rm(root, { recursive: true, force: true });
	});
});
