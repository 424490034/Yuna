/**
 * sessionPersistTrimCore 测试 — 会话持久化裁剪与签名块保留（TDD，WS-AB AB5）。
 *
 * 覆盖：缺省关闭 bit-identical、超长字符串裁剪边界、签名块不裁、
 * 图片载荷外置为 blob 引用、结构化助手载荷字符串内降级裁剪。
 */
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import {
	BLOB_EXTERNALIZE_MIN_CHARS,
	MAX_PERSIST_CHARS,
	PERSIST_TRIM_NOTICE,
	prepareEntriesForPersistence,
} from '../sessionPersistTrimCore';
import { isBlobRef, parseBlobRef } from '../../chat/attachmentRefTextCore';
import { StoreStorageKey } from '../../../../../consts';
import { getIdeYunaSettingsStore } from '../../chat/ideYunaSettingsStore';
import { appendEntries } from '../sessionJsonlCore';

/** 每例独立的临时目录 */
let root: string;

beforeEach(() => {
	root = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-persist-trim-'));
});

afterEach(() => {
	fs.rmSync(root, { recursive: true, force: true });
});

/** 启用外置的注入选项（sessionFile 指向临时会话文件派生 blob 目录） */
function enabledOptions(): { sessionFile: string; enabled: true } {
	return {
		sessionFile: path.join(root, 'yuna-sessions', 'ws', 't1.jsonl'),
		enabled: true,
	};
}

describe('缺省关闭（bit-identical 基线）', () => {
	it('未传 enabled 且未启用设置时原样返回同一引用', () => {
		const entries = [
			{ id: '1', kind: 'message', content: 'x'.repeat(MAX_PERSIST_CHARS + 10) },
		];
		expect(prepareEntriesForPersistence(entries)).toBe(entries);
	});

	it('enabled=false 时超长内容也不裁剪', () => {
		const entries = [{ id: '1', kind: 'message', content: 'y'.repeat(MAX_PERSIST_CHARS + 10) }];
		expect(prepareEntriesForPersistence(entries, { enabled: false })).toBe(entries);
	});
});

describe('超长字符串裁剪（AB5）', () => {
	it('超限字符串被裁剪并附截断标记', () => {
		const long = 'a'.repeat(MAX_PERSIST_CHARS + 100);
		const entries = [{ id: '1', kind: 'message', note: long }];
		const out = prepareEntriesForPersistence(entries, enabledOptions()) as Array<{
			note: string;
		}>;
		expect(out[0].note.endsWith(PERSIST_TRIM_NOTICE)).toBe(true);
		expect(out[0].note.length).toBeLessThanOrEqual(MAX_PERSIST_CHARS);
	});

	it('恰好等于上限不裁剪（边界）', () => {
		const exact = 'b'.repeat(MAX_PERSIST_CHARS);
		const entries = [{ id: '1', note: exact }];
		const out = prepareEntriesForPersistence(entries, enabledOptions()) as Array<{ note: string }>;
		expect(out).toBe(entries);
	});

	it('裁剪保留头部内容', () => {
		const long = `HEAD-${'c'.repeat(MAX_PERSIST_CHARS + 50)}`;
		const entries = [{ id: '1', note: long }];
		const out = prepareEntriesForPersistence(entries, enabledOptions()) as Array<{ note: string }>;
		expect(out[0].note.startsWith('HEAD-')).toBe(true);
	});
});

describe('签名块保留（AB5）', () => {
	it('thinking 块携带签名时整体不裁（超限也原样）', () => {
		const block = {
			type: 'thinking',
			text: 't'.repeat(MAX_PERSIST_CHARS + 10),
			signature: 'sig-'.repeat(100),
		};
		const entries = [{ id: '1', blocks: [block] }];
		const out = prepareEntriesForPersistence(entries, enabledOptions()) as Array<{
			blocks: Array<{ text: string; signature: string }>;
		}>;
		expect(out[0].blocks[0].text).toBe(block.text);
		expect(out[0].blocks[0].signature).toBe(block.signature);
	});

	it('脱敏思考密文 redactedData 不裁', () => {
		const block = {
			type: 'thinking',
			text: '',
			redactedData: 'r'.repeat(MAX_PERSIST_CHARS + 10),
		};
		const entries = [{ id: '1', blocks: [block] }];
		const out = prepareEntriesForPersistence(entries, enabledOptions()) as Array<{
			blocks: Array<{ redactedData: string }>;
		}>;
		expect(out[0].blocks[0].redactedData).toBe(block.redactedData);
	});

	it('无签名的 thinking 块超限仍会被裁剪', () => {
		const block = { type: 'thinking', text: 'z'.repeat(MAX_PERSIST_CHARS + 10) };
		const entries = [{ id: '1', blocks: [block] }];
		const out = prepareEntriesForPersistence(entries, enabledOptions()) as Array<{
			blocks: Array<{ text: string }>;
		}>;
		expect(out[0].blocks[0].text.endsWith(PERSIST_TRIM_NOTICE)).toBe(true);
	});

	it('compaction 签名键不裁', () => {
		const entry = {
			id: '1',
			kind: 'compaction',
			summary: 's'.repeat(MAX_PERSIST_CHARS + 10),
			signature: 'compact-sig',
		};
		const entries = [entry];
		const out = prepareEntriesForPersistence(entries, enabledOptions()) as Array<{
			summary: string;
			signature: string;
		}>;
		expect(out[0].summary.endsWith(PERSIST_TRIM_NOTICE)).toBe(true);
		expect(out[0].signature).toBe('compact-sig');
	});
});

describe('图片载荷外置（AB5 × AB1/AB2）', () => {
	it('base64 图片块超阈值外置为 blob 引用且可取回', () => {
		const base64 = Buffer.from('png-bytes-01234567', 'utf8').toString('base64').repeat(45);
		const entries = [
			{
				id: '1',
				blocks: [{ type: 'image', mediaType: 'image/png', data: base64 }],
			},
		];
		const out = prepareEntriesForPersistence(entries, enabledOptions()) as Array<{
			blocks: Array<{ type: string; data: string; mediaType: string }>;
		}>;
		const block = out[0].blocks[0];
		expect(isBlobRef(block.data)).toBe(true);
		const hash = parseBlobRef(block.data);
		expect(hash).not.toBeNull();
		// info blob 目录与会话文件同根派生：可按哈希取回原字节
		const blobDir = path.join(root, 'yuna-sessions', 'blobs');
		const loaded = fs.readFileSync(path.join(blobDir, hash ?? ''), 'base64');
		expect(loaded).toBe(base64);
	});

	it('小体量 base64 不外置（阈值边界）', () => {
		const small = Buffer.from('tiny', 'utf8').toString('base64');
		const entries = [
			{ id: '1', blocks: [{ type: 'image', mediaType: 'image/png', data: small }] },
		];
		const out = prepareEntriesForPersistence(entries, enabledOptions()) as Array<{
			blocks: Array<{ data: string }>;
		}>;
		expect(out).toBe(entries);
	});

	it('http 地址图片块不外置', () => {
		const entries = [
			{
				id: '1',
				blocks: [{ type: 'image', mediaType: 'image/png', data: 'https://example.com/a.png' }],
			},
		];
		const out = prepareEntriesForPersistence(entries, enabledOptions()) as Array<unknown>;
		expect(out).toBe(entries);
	});

	it('已是 blob 引用的图片块不重复外置', () => {
		const base64 = Buffer.from('again-012345678', 'utf8').toString('base64').repeat(60);
		const first = prepareEntriesForPersistence(
			[{ id: '1', blocks: [{ type: 'image', mediaType: 'image/png', data: base64 }] }],
			enabledOptions(),
		) as Array<{ blocks: Array<{ data: string }> }>;
		const second = prepareEntriesForPersistence(
			JSON.parse(JSON.stringify(first)),
			enabledOptions(),
		) as Array<{ blocks: Array<{ data: string }> }>;
		expect(second[0].blocks[0].data).toBe(first[0].blocks[0].data);
	});

	it('结构化结果图片块（source.data）外置且保留其他字段', () => {
		const base64 = Buffer.from('structured-0123456', 'utf8').toString('base64').repeat(45);
		const entries = [
			{
				id: '1',
				parts: [
					{
						type: 'tool',
						resultStructured: [
							{ type: 'text', text: 'hit' },
							{ type: 'image', source: { type: 'base64', media_type: 'image/png', data: base64 } },
						],
					},
				],
			},
		];
		const out = prepareEntriesForPersistence(entries, enabledOptions()) as Array<{
			parts: Array<{ resultStructured: Array<Record<string, unknown>> }>;
		}>;
		const imageBlock = out[0].parts[0].resultStructured[1] as {
			source: { data: string; media_type: string };
		};
		expect(isBlobRef(imageBlock.source.data)).toBe(true);
		expect(imageBlock.source.media_type).toBe('image/png');
	});
});

describe('结构化助手载荷字符串（AB5）', () => {
	it('超限载荷字符串降级裁剪不再可解析', () => {
		const payload = JSON.stringify({
			_asyncAssistant: 1,
			v: 1,
			parts: [{ type: 'tool', toolUseId: 'x', name: 'n', args: {}, result: 'r', success: true }],
		});
		const oversized = payload.slice(0, 20) + 'q'.repeat(MAX_PERSIST_CHARS + 10);
		const entries = [{ id: '1', kind: 'message', role: 'assistant', content: oversized }];
		const out = prepareEntriesForPersistence(entries, enabledOptions()) as Array<{ content: string }>;
		expect(out[0].content.endsWith(PERSIST_TRIM_NOTICE)).toBe(true);
	});

	it('载荷内超长 result 被裁剪且 reasoning 签名保留', () => {
		const payload = JSON.stringify({
			_asyncAssistant: 1,
			v: 1,
			parts: [
				{ type: 'tool', toolUseId: 'x', name: 'n', args: {}, result: 'r'.repeat(MAX_PERSIST_CHARS + 10), success: true },
			],
			reasoning: [{ text: 'think', signature: 'provider-signature', step: 0 }],
		});
		const entries = [{ id: '1', kind: 'message', role: 'assistant', content: payload }];
		const out = prepareEntriesForPersistence(entries, enabledOptions()) as Array<{ content: string }>;
		const reparsed = JSON.parse(out[0].content) as {
			parts: Array<{ result: string }>;
			reasoning: Array<{ signature: string }>;
		};
		expect(out[0].content.length).toBeLessThan(payload.length);
		expect(reparsed.parts[0].result.endsWith(PERSIST_TRIM_NOTICE)).toBe(true);
		expect(reparsed.reasoning[0].signature).toBe('provider-signature');
	});

	it('无变化的载荷字符串原样保留（同一引用）', () => {
		const payload = JSON.stringify({
			_asyncAssistant: 1,
			v: 1,
			parts: [{ type: 'text', text: '普通文本', step: 0 }],
		});
		const entries = [{ id: '1', content: payload }];
		const out = prepareEntriesForPersistence(entries, enabledOptions()) as Array<{ content: string }>;
		expect(out).toBe(entries);
	});
});

describe('落盘接线（sessionJsonlCore × AB5）', () => {
	it('追加写入：关闭时字节与直接序列化一致（零漂移）', async () => {
		const { appendEntries } = await import('../../session/sessionJsonlCore');
		const file = path.join(root, 'zero', 't.jsonl');
		fs.mkdirSync(path.dirname(file), { recursive: true });
		fs.writeFileSync(file, '{"v":1,"threadId":"t","workspaceKey":"w","createdAt":1,"title":"x"}\n', 'utf8');
		const entry = { id: '1', kind: 'message', note: 'x'.repeat(MAX_PERSIST_CHARS + 10) };
		await appendEntries(file, [entry]);
		const text = fs.readFileSync(file, 'utf8');
		expect(text).toContain(JSON.stringify(entry));
		expect(text).not.toContain(PERSIST_TRIM_NOTICE);
	});

	it('追加写入：开启时超长内容被裁剪落盘', async () => {
		try {
			// info 经设置域开启外置（appendEntries 走缺省判定，无注入覆盖）
			getIdeYunaSettingsStore().set(StoreStorageKey.IdeYunaSettingsStore, {
				agent: { blob: { enabled: true } },
			});
			const file = path.join(root, 'yuna-sessions', 'ws2', 't2.jsonl');
			fs.mkdirSync(path.dirname(file), { recursive: true });
			fs.writeFileSync(
				file,
				'{"v":1,"threadId":"t2","workspaceKey":"ws2","createdAt":1,"title":"x"}\n',
				'utf8',
			);
			const entry = { id: '2', kind: 'message', note: 'y'.repeat(MAX_PERSIST_CHARS + 10) };
			await appendEntries(file, [entry]);
			const text = fs.readFileSync(file, 'utf8');
			// info JSONL 行内换行经序列化转义：断言截断标记的转义形态（\n 字面两字符）
			expect(text).toContain(JSON.stringify(PERSIST_TRIM_NOTICE).slice(1, -1));
		} finally {
			getIdeYunaSettingsStore().delete(StoreStorageKey.IdeYunaSettingsStore);
		}
	});
});

describe('阈值常量', () => {
	it('外置最小阈值与裁剪上限为正数', () => {
		expect(BLOB_EXTERNALIZE_MIN_CHARS).toBeGreaterThanOrEqual(1024);
		expect(MAX_PERSIST_CHARS).toBeGreaterThan(0);
	});
});
