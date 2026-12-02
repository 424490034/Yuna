// info 运行时门面单测：幂等落库、被过滤留痕、未初始化降级、预览截断、Thread 查询

import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
	closeRuntimeStore,
	findRecordedTrigger,
	listRecordedTriggers,
	recordTrigger,
	type RuntimeTriggerInput,
} from './runtimeCore';
import { createTriggerId } from './idsCore';

/** 构造一条合法输入 */
const makeInput = (overrides: Partial<RuntimeTriggerInput> = {}): RuntimeTriggerInput => ({
	source: 'im',
	sourceId: 'feishu-account-1',
	actor: 'user-alice',
	human: true,
	objectId: 'msg-1001',
	threadKey: 'channel:feishu:acct:chat-1',
	preview: '帮我看下登录接口 500',
	at: '2026-11-29T02:00:00.000Z',
	payload: { text: '帮我看下登录接口 500' },
	...overrides,
});

describe('Super-agent 运行时门面', () => {
	/** 每个用例独立状态目录 */
	let stateDir: string;

	beforeEach(() => {
		stateDir = mkdtempSync(join(tmpdir(), 'sa-runtime-'));
	});

	afterEach(() => {
		closeRuntimeStore();
		rmSync(stateDir, { recursive: true, force: true });
	});

	it('首次投放落库，可按 id 与 Thread 查回', () => {
		const input = makeInput();
		expect(recordTrigger(input, stateDir)).toBe('stored');

		const id = createTriggerId({
			source: input.source,
			sourceId: input.sourceId,
			objectId: input.objectId,
			at: input.at,
		});
		const record = findRecordedTrigger(id);
		expect(record?.threadKey).toBe(input.threadKey);
		expect(record?.human).toBe(true);
		expect(record?.nodeId).toBe('local');
		expect(record?.disposition).toBe('pending');
		expect(listRecordedTriggers(input.threadKey)).toHaveLength(1);
	});

	it('同来源同对象同时刻二次投放为 duplicate，不重复入库', () => {
		expect(recordTrigger(makeInput(), stateDir)).toBe('stored');
		expect(recordTrigger(makeInput(), stateDir)).toBe('duplicate');
		expect(listRecordedTriggers('channel:feishu:acct:chat-1')).toHaveLength(1);
	});

	it('未监听的事件仍落库并记 filtered 与原因码', () => {
		const result = recordTrigger(
			makeInput({ listened: false, filterCode: 'sender_not_member', objectId: 'msg-2002' }),
			stateDir,
		);
		expect(result).toBe('filtered');

		const id = createTriggerId({
			source: 'im',
			sourceId: 'feishu-account-1',
			objectId: 'msg-2002',
			at: '2026-11-29T02:00:00.000Z',
		});
		const record = findRecordedTrigger(id);
		expect(record?.disposition).toBe('filtered');
		expect(record?.filterCode).toBe('sender_not_member');
	});

	it('缺省 filterCode 时回落 not_listened', () => {
		recordTrigger(makeInput({ listened: false, objectId: 'msg-3003' }), stateDir);
		const id = createTriggerId({
			source: 'im',
			sourceId: 'feishu-account-1',
			objectId: 'msg-3003',
			at: '2026-11-29T02:00:00.000Z',
		});
		expect(findRecordedTrigger(id)?.filterCode).toBe('not_listened');
	});

	it('未提供服务目录时降级为 skipped，不抛错', () => {
		expect(() => recordTrigger(makeInput())).not.toThrow();
		expect(recordTrigger(makeInput())).toBe('skipped');
	});

	it('超长预览被截断且保留省略号', () => {
		const longText = 'a'.repeat(900);
		recordTrigger(makeInput({ preview: longText, objectId: 'msg-4004' }), stateDir);
		const id = createTriggerId({
			source: 'im',
			sourceId: 'feishu-account-1',
			objectId: 'msg-4004',
			at: '2026-11-29T02:00:00.000Z',
		});
		const preview = findRecordedTrigger(id)?.preview ?? '';
		expect(preview.length).toBeLessThan(longText.length);
		expect(preview.endsWith('…')).toBe(true);
	});

	it('不可序列化载荷不影响落库', () => {
		const circular: Record<string, unknown> = {};
		circular.self = circular;
		expect(recordTrigger(makeInput({ payload: circular, objectId: 'msg-5005' }), stateDir)).toBe('stored');
		const id = createTriggerId({
			source: 'im',
			sourceId: 'feishu-account-1',
			objectId: 'msg-5005',
			at: '2026-11-29T02:00:00.000Z',
		});
		expect(findRecordedTrigger(id)?.payload).toBe('{}');
	});
});
