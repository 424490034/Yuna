import {
	MAX_PARTIAL_TURN_CHARS,
	buildGateResumeResponse,
	buildPendingGateRecord,
	evaluateGateResumeEntry,
	findPendingGateRecordById,
	findPendingToolPart,
	markGateRecordDegraded,
	mergePendingInteractionSources,
	normalizePendingInteractionsMap,
	reconcilePendingInteractions,
	replayPartsIntoBuilder,
	refreshPendingGateRecords,
	runGateToolResume,
	shouldFlushGateRefresh,
	resolveResumeAgentContext,
	validateGateRecordForResume,
	type PendingGateRecord,
} from '../gateResumeCore';
import {
	createStructuredTurnBuilder,
	parseAgentAssistantPayload,
} from '../structuredAssistantCore';

/** 构造结构化轮次载荷（测试基线） */
function makePayload(
	parts: Array<Record<string, unknown>>,
): ReturnType<typeof parseAgentAssistantPayload> {
	return parseAgentAssistantPayload(
		JSON.stringify({ _asyncAssistant: 1, v: 1, parts }),
	);
}

/** 构造合法门记录（测试基线） */
function makeRecord(overrides: Partial<PendingGateRecord> = {}): PendingGateRecord {
	return {
		kind: 'tool_approval',
		id: 'ta:t1:100:0',
		threadId: 't1',
		createdAt: 100,
		request: { approvalId: 'ta:t1:100:0', toolName: 'run_command' },
		partialTurn: '{"_asyncAssistant":1,"v":1,"parts":[]}',
		turnMeta: { mode: 'chat' },
		...overrides,
	};
}

describe('normalizePendingInteractionsMap', () => {
	it('非对象输入返回空表', () => {
		expect(normalizePendingInteractionsMap(undefined)).toEqual({});
		expect(normalizePendingInteractionsMap('bad')).toEqual({});
		expect(normalizePendingInteractionsMap(42)).toEqual({});
	});

	it('值非数组的条目剔除，合法数组保留', () => {
		const raw = {
			t1: [makeRecord()],
			t2: 'not-array',
			t3: [makeRecord({ id: 'ui:t3:1:0', kind: 'user_input', request: { requestId: 'ui:t3:1:0' } })],
		};
		const out = normalizePendingInteractionsMap(raw);
		expect(Object.keys(out)).toEqual(['t1', 't3']);
		expect(out.t1).toHaveLength(1);
		expect(out.t3).toHaveLength(1);
	});

	it('全部条目无效的键整体剔除', () => {
		const raw = { t1: [{ broken: true }], t2: 'x' };
		expect(normalizePendingInteractionsMap(raw)).toEqual({});
	});
});

describe('reconcilePendingInteractions', () => {
	/** 对账回调工厂（默认仅 t1 为已知线程，无活 waiter） */
	function makeCallbacks(knownThreads: string[], liveByThread: Record<string, string[]> = {}) {
		return {
			isKnownThread: (threadId: string) => knownThreads.includes(threadId),
			liveIdsForThread: (threadId: string) => new Set(liveByThread[threadId] ?? []),
		};
	}

	it('孤儿线程键删除（threadId 不在线程列表）', () => {
		const snapshot = {
			pendingInteractions: {
				t1: [makeRecord()],
				gone: [makeRecord({ id: 'ta:gone:1:0', threadId: 'gone' })],
			},
		} as unknown as { pendingInteractions: Record<string, PendingGateRecord[]> };
		const cb = makeCallbacks(['t1']);
		reconcilePendingInteractions(snapshot, cb.isKnownThread, cb.liveIdsForThread);
		expect(Object.keys(snapshot.pendingInteractions)).toEqual(['t1']);
	});

	it('线程存在而 waiter 表无的门标记 interrupted（无 reason，重启恢复态）', () => {
		const record = makeRecord();
		const snapshot = {
			pendingInteractions: { t1: [record] },
		} as unknown as { pendingInteractions: Record<string, PendingGateRecord[]> };
		const cb = makeCallbacks(['t1']);
		reconcilePendingInteractions(snapshot, cb.isKnownThread, cb.liveIdsForThread);
		expect(snapshot.pendingInteractions.t1[0].interrupted).toBe(true);
		expect(snapshot.pendingInteractions.t1[0].interruptedReason).toBeUndefined();
	});

	it('team 模式门记录对账直接降级灰态（团队状态机已终止，无法续跑）', () => {
		const record = makeRecord({ turnMeta: { mode: 'team' } });
		const snapshot = {
			pendingInteractions: { t1: [record] },
		} as unknown as { pendingInteractions: Record<string, PendingGateRecord[]> };
		const cb = makeCallbacks(['t1']);
		reconcilePendingInteractions(snapshot, cb.isKnownThread, cb.liveIdsForThread);
		expect(snapshot.pendingInteractions.t1[0].interrupted).toBe(true);
		expect(snapshot.pendingInteractions.t1[0].interruptedReason).toBe(
			'团队会话已随重启结束，无法自动续跑',
		);
	});

	it('活门不受 team 降级影响（waiter 表仍有的门原样保留）', () => {
		const record = makeRecord({ turnMeta: { mode: 'team' } });
		const snapshot = {
			pendingInteractions: { t1: [record] },
		} as unknown as { pendingInteractions: Record<string, PendingGateRecord[]> };
		const cb = makeCallbacks(['t1'], { t1: ['ta:t1:100:0'] });
		reconcilePendingInteractions(snapshot, cb.isKnownThread, cb.liveIdsForThread);
		expect(snapshot.pendingInteractions.t1[0].interrupted).toBeUndefined();
	});

	it('waiter 表仍有的门保持原样（活门）', () => {
		const record = makeRecord();
		const snapshot = {
			pendingInteractions: { t1: [record] },
		} as unknown as { pendingInteractions: Record<string, PendingGateRecord[]> };
		const cb = makeCallbacks(['t1'], { t1: ['ta:t1:100:0'] });
		reconcilePendingInteractions(snapshot, cb.isKnownThread, cb.liveIdsForThread);
		expect(snapshot.pendingInteractions.t1[0].interrupted).toBeUndefined();
	});

	it('空列表键顺手删除', () => {
		const snapshot = {
			pendingInteractions: { t1: [] },
		} as unknown as { pendingInteractions: Record<string, PendingGateRecord[]> };
		const cb = makeCallbacks(['t1']);
		reconcilePendingInteractions(snapshot, cb.isKnownThread, cb.liveIdsForThread);
		expect(snapshot.pendingInteractions.t1).toBeUndefined();
	});
});

describe('MAX_PARTIAL_TURN_CHARS', () => {
	it('体积兜底为 256KB', () => {
		expect(MAX_PARTIAL_TURN_CHARS).toBe(262144);
	});
});

describe('buildPendingGateRecord', () => {
	const baseEvt = {
		action: 'add' as const,
		kind: 'tool_approval' as const,
		id: 'ta:t1:100:0',
		threadId: 't1',
		createdAt: 100,
		request: { approvalId: 'ta:t1:100:0', toolName: 'run_command' },
	};

	it('构造完整门记录（含 partialTurn 与 turnMeta）', () => {
		const record = buildPendingGateRecord(
			baseEvt,
			'{"_asyncAssistant":1,"v":1,"parts":[]}',
			{ mode: 'chat', workspaceRoot: 'D:/ws', consecutiveToolFailures: 1 },
		);
		expect(record).not.toBeNull();
		expect(record).toMatchObject({
			kind: 'tool_approval',
			id: 'ta:t1:100:0',
			threadId: 't1',
			createdAt: 100,
			partialTurn: '{"_asyncAssistant":1,"v":1,"parts":[]}',
		});
		expect(record?.turnMeta.workspaceRoot).toBe('D:/ws');
		expect(record?.turnMeta.consecutiveToolFailures).toBe(1);
	});

	it('agentId 事件透传到记录', () => {
		const record = buildPendingGateRecord(
			{ ...baseEvt, agentId: 'agent-x' },
			'{}',
			{ mode: 'team' },
		);
		expect(record?.agentId).toBe('agent-x');
		expect(record?.turnMeta.mode).toBe('team');
	});

	it('partialTurn 超限返回 null（放弃续跑记录，降级路径）', () => {
		const huge = 'x'.repeat(MAX_PARTIAL_TURN_CHARS + 1);
		expect(buildPendingGateRecord(baseEvt, huge, { mode: 'chat' })).toBeNull();
	});

	it('remove 事件不构造记录', () => {
		expect(
			buildPendingGateRecord(
				{ action: 'remove', kind: 'tool_approval', id: 'x', threadId: 't1' },
				'{}',
				{ mode: 'chat' },
			),
		).toBeNull();
	});
});

describe('mergePendingInteractionSources', () => {
	/** 构造活 waiter 条目（PendingInteractionSnapshot 形态基线） */
	function makeLive(id: string, createdAt: number) {
		return {
			kind: 'tool_approval' as const,
			id,
			threadId: 't1',
			createdAt,
			request: { approvalId: id, toolName: 'run_command' },
		};
	}

	it('仅活 waiter：原样输出且不带 interrupted 标注', () => {
		const out = mergePendingInteractionSources([makeLive('ta:t1:1:0', 100)], []);
		expect(out).toHaveLength(1);
		expect(out[0]).toEqual(makeLive('ta:t1:1:0', 100));
		expect(out[0].interrupted).toBeUndefined();
	});

	it('仅恢复态门：全部带 interrupted=true', () => {
		const out = mergePendingInteractionSources([], [makeRecord()]);
		expect(out).toHaveLength(1);
		expect(out[0].id).toBe('ta:t1:100:0');
		expect(out[0].interrupted).toBe(true);
	});

	it('同 id 活 waiter 优先，恢复态记录去重剔除', () => {
		const out = mergePendingInteractionSources(
			[makeLive('ta:t1:100:0', 100)],
			[makeRecord()],
		);
		expect(out).toHaveLength(1);
		expect(out[0].interrupted).toBeUndefined();
	});

	it('跨源按 createdAt 升序合并输出', () => {
		const out = mergePendingInteractionSources(
			[makeLive('ta:t1:2:0', 200)],
			[makeRecord({ id: 'ui:t1:1:0', kind: 'user_input', createdAt: 100, request: { requestId: 'ui:t1:1:0' } })],
		);
		expect(out.map((i) => i.id)).toEqual(['ui:t1:1:0', 'ta:t1:2:0']);
	});

	it('降级灰态记录保留 interruptedReason', () => {
		const out = mergePendingInteractionSources(
			[],
			[makeRecord({ interruptedReason: '恢复失败：上下文缺失' })],
		);
		expect(out[0].interrupted).toBe(true);
		expect(out[0].interruptedReason).toBe('恢复失败：上下文缺失');
	});
});

describe('findPendingToolPart', () => {
	it('返回末个未完成工具块（result 空且 success=false）', () => {
		const payload = makePayload([
			{ type: 'text', text: 'a' },
			{ type: 'tool', toolUseId: 't1', name: 'run_command', args: { command: 'x' }, result: '', success: false },
			{ type: 'tool', toolUseId: 't2', name: 'write_file', args: { relPath: 'a' }, result: '', success: false },
		]);
		expect(findPendingToolPart(payload)?.toolUseId).toBe('t2');
	});

	it('全部工具已完成时返回 null', () => {
		const payload = makePayload([
			{ type: 'tool', toolUseId: 't1', name: 'run_command', args: {}, result: 'ok', success: true },
		]);
		expect(findPendingToolPart(payload)).toBeNull();
	});

	it('无工具块返回 null', () => {
		expect(findPendingToolPart(makePayload([{ type: 'text', text: 'a' }]))).toBeNull();
		expect(findPendingToolPart(null)).toBeNull();
	});
});

describe('replayPartsIntoBuilder', () => {
	it('回放文本与已完成工具块，序列化结果与原轮一致', () => {
		const raw = JSON.stringify({
			_asyncAssistant: 1,
			v: 1,
			parts: [
				{ type: 'text', text: 'a', step: 0 },
				{ type: 'tool', toolUseId: 't1', name: 'run_command', args: { command: 'x' }, result: 'done', success: true, step: 0 },
			],
		});
		const payload = parseAgentAssistantPayload(raw);
		const builder = createStructuredTurnBuilder();
		replayPartsIntoBuilder(builder, payload);
		expect(builder.serialize()).toBe(raw);
		expect(builder.flattenText()).toBe('a');
		expect(builder.countToolCalls()).toBe(1);
	});

	it('回放未完成工具块保留中断语义（result 空串 success=false）', () => {
		const raw = JSON.stringify({
			_asyncAssistant: 1,
			v: 1,
			parts: [
				{ type: 'tool', toolUseId: 't1', name: 'write_file', args: { relPath: 'a' }, result: '', success: false },
			],
		});
		const builder = createStructuredTurnBuilder();
		replayPartsIntoBuilder(builder, parseAgentAssistantPayload(raw));
		const parsed = parseAgentAssistantPayload(builder.serialize());
		const tool = parsed?.parts[0];
		expect(tool).toMatchObject({ type: 'tool', toolUseId: 't1', result: '', success: false });
	});

	it('回放 reasoning 与 step，续跑序列化保留思考（P1-17b）', () => {
		const reasoning = [
			{ text: '先分析', step: 0 },
			{ text: '再执行', signature: 'sig_x', model: 'model-a', step: 1 },
			{ text: '', redactedData: 'redacted_blob', model: 'model-a', step: 1 },
		];
		const raw = JSON.stringify({
			_asyncAssistant: 1,
			v: 1,
			parts: [
				{ type: 'text', text: '第一段', step: 0 },
				{ type: 'tool', toolUseId: 't1', name: 'write_file', args: { relPath: 'a' }, result: '', success: false, step: 0 },
				{ type: 'text', text: '第二段', step: 1 },
			],
			reasoning,
		});
		const builder = createStructuredTurnBuilder();
		replayPartsIntoBuilder(builder, parseAgentAssistantPayload(raw));
		const parsed = parseAgentAssistantPayload(builder.serialize());
		expect(parsed?.reasoning).toEqual(reasoning);
		// info step 边界同样保真：续跑后的历史回放按同 step 组装思考与正文
		expect(parsed?.parts.map((part) => part.step)).toEqual([0, 0, 1]);
	});

	it('无 reasoning 的旧记录回放后不写 reasoning 字段（P1-17b）', () => {
		const raw = JSON.stringify({
			_asyncAssistant: 1,
			v: 1,
			parts: [{ type: 'text', text: 'a', step: 0 }],
		});
		const builder = createStructuredTurnBuilder();
		replayPartsIntoBuilder(builder, parseAgentAssistantPayload(raw));
		expect(parseAgentAssistantPayload(builder.serialize())?.reasoning).toBeUndefined();
	});

	it('超大 step 按分组重编号回放，不放大处理次数', () => {
		const raw = JSON.stringify({
			_asyncAssistant: 1,
			v: 1,
			parts: [
				{ type: 'text', text: 'a', step: 1_000_000_000 },
				{ type: 'text', text: 'b', step: 1_000_000_000 },
			],
			reasoning: [{ text: '思考', step: 1_000_000_000 }],
		});
		const builder = createStructuredTurnBuilder();
		replayPartsIntoBuilder(builder, parseAgentAssistantPayload(raw));
		const parsed = parseAgentAssistantPayload(builder.serialize());
		// info 同 step 文本合并为单块（构建器语义），步号重编号为 0
		expect(parsed?.parts).toEqual([{ type: 'text', text: 'ab', step: 0 }]);
		expect(parsed?.reasoning).toEqual([{ text: '思考', step: 0 }]);
	});
});

describe('markGateRecordDegraded', () => {
	it('返回带中断原因的降级副本（不改动原记录）', () => {
		const record = makeRecord();
		const degraded = markGateRecordDegraded(record, '恢复失败：轮次快照损坏');
		expect(degraded.interrupted).toBe(true);
		expect(degraded.interruptedReason).toBe('恢复失败：轮次快照损坏');
		expect(record.interruptedReason).toBeUndefined();
	});
});

describe('buildGateResumeResponse', () => {
	it('tool_approval：approved 布尔透传', () => {
		expect(buildGateResumeResponse('tool_approval', { approved: true })).toEqual({
			kind: 'tool_approval',
			approved: true,
		});
		expect(buildGateResumeResponse('tool_approval', {})).toEqual({
			kind: 'tool_approval',
			approved: false,
		});
	});

	it('user_input：aborted 透传（取消不校验字段）', () => {
		expect(buildGateResumeResponse('user_input', { aborted: true })).toEqual({
			kind: 'user_input',
			data: {},
			aborted: true,
		});
	});

	it('user_input：data 透传（缺失回退空对象）', () => {
		expect(buildGateResumeResponse('user_input', { data: { q1: 'a' } })).toEqual({
			kind: 'user_input',
			data: { q1: 'a' },
		});
		expect(buildGateResumeResponse('user_input', {})).toEqual({
			kind: 'user_input',
			data: {},
		});
	});

	it('plan_question：answerText/skipped 透传', () => {
		expect(
			buildGateResumeResponse('plan_question', { answerText: '方案A', skipped: false }),
		).toEqual({ kind: 'plan_question', answerText: '方案A', skipped: false });
		expect(buildGateResumeResponse('plan_question', { skipped: true })).toEqual({
			kind: 'plan_question',
			answerText: '',
			skipped: true,
		});
	});

	it('mistake_limit：continue/stop/hint 三分支决策映射', () => {
		expect(buildGateResumeResponse('mistake_limit', { action: 'continue' })).toEqual({
			kind: 'mistake_limit',
			decision: { action: 'continue' },
		});
		expect(buildGateResumeResponse('mistake_limit', { action: 'stop', message: '停' })).toEqual({
			kind: 'mistake_limit',
			decision: { action: 'stop', message: '停' },
		});
		expect(buildGateResumeResponse('mistake_limit', { action: 'hint', hint: '补充' })).toEqual({
			kind: 'mistake_limit',
			decision: { action: 'hint', userText: '补充' },
		});
		expect(buildGateResumeResponse('mistake_limit', { action: 'bad' })).toBeNull();
	});

	it('未知 kind 返回 null', () => {
		expect(buildGateResumeResponse('unknown' as PendingGateRecord['kind'], {})).toBeNull();
	});
});

describe('findPendingGateRecordById', () => {
	/** 构造快照形参（多线程门记录表基线） */
	function makeSnapshot(records: PendingGateRecord[]): {
		pendingInteractions: Record<string, PendingGateRecord[]>;
	} {
		return { pendingInteractions: { t1: records } };
	}

	it('命中返回记录与所属线程 id', () => {
		const record = makeRecord();
		const hit = findPendingGateRecordById(makeSnapshot([record]), 'tool_approval', 'ta:t1:100:0');
		expect(hit).not.toBeNull();
		expect(hit?.threadId).toBe('t1');
		expect(hit?.record.id).toBe('ta:t1:100:0');
	});

	it('kind 不匹配不命中（跨门类别响应不串线）', () => {
		const record = makeRecord({ kind: 'user_input', id: 'ui:t1:100:0', request: { requestId: 'ui:t1:100:0' } });
		expect(findPendingGateRecordById(makeSnapshot([record]), 'tool_approval', 'ui:t1:100:0')).toBeNull();
	});

	it('未命中返回 null', () => {
		expect(findPendingGateRecordById(makeSnapshot([makeRecord()]), 'tool_approval', 'ta:gone:1:0')).toBeNull();
		expect(findPendingGateRecordById({ pendingInteractions: {} }, 'tool_approval', 'ta:t1:100:0')).toBeNull();
	});

	it('二次响应幂等：首次消费移除后第二次查无记录（多窗口 no-op）', () => {
		// info 模拟 respondRestoredGate 语义：查（纯函数）+ 删（同步过滤）在同一同步块内完成
		const record = makeRecord();
		const snapshot = makeSnapshot([record]);
		const first = findPendingGateRecordById(snapshot, 'tool_approval', 'ta:t1:100:0');
		expect(first).not.toBeNull();
		// 首次响应：同步移除（模拟 removePendingGateRecord 的过滤删键）
		snapshot.pendingInteractions.t1 = snapshot.pendingInteractions.t1.filter((r) => r.id !== 'ta:t1:100:0');
		// 第二窗口响应：查无记录 → 返回 not-pending（不重复执行）
		const second = findPendingGateRecordById(snapshot, 'tool_approval', 'ta:t1:100:0');
		expect(second).toBeNull();
	});
});

describe('resolveResumeAgentContext', () => {
	it('无 agentId 的主轮记录直接放行（agentId 空串）', () => {
		const record = makeRecord();
		const result = resolveResumeAgentContext(record, () => false);
		expect(result).toEqual({ ok: true, agentId: '' });
	});

	it('agentId 命中子任务时透传标识（续跑同一执行段）', () => {
		const record = makeRecord({ agentId: 'agent-x' });
		const result = resolveResumeAgentContext(record, (id) => id === 'agent-x');
		expect(result).toEqual({ ok: true, agentId: 'agent-x' });
	});

	it('agentId 存在但子任务缺失时返回降级原因', () => {
		const record = makeRecord({ agentId: 'agent-gone' });
		const result = resolveResumeAgentContext(record, () => false);
		expect(result).toEqual({ ok: false, reason: '恢复失败：子任务上下文缺失' });
	});
});

describe('validateGateRecordForResume', () => {
	it('合法 partialTurn 返回载荷与待续工具块', () => {
		const raw = JSON.stringify({
			_asyncAssistant: 1,
			v: 1,
			parts: [
				{ type: 'text', text: 'a' },
				{ type: 'tool', toolUseId: 't1', name: 'run_command', args: { command: 'x' }, result: '', success: false },
			],
		});
		const record = makeRecord({ partialTurn: raw });
		const result = validateGateRecordForResume(record);
		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.payload).not.toBeNull();
			expect(result.pendingToolPart?.toolUseId).toBe('t1');
		}
	});

	it('畸形 JSON 降级（快照损坏 reason）', () => {
		const result = validateGateRecordForResume(makeRecord({ partialTurn: '{broken' }));
		expect(result).toEqual({ ok: false, reason: '恢复失败：轮次快照损坏' });
	});

	it('partialTurn 超限降级（快照超限 reason，先于 parse 判定）', () => {
		const record = makeRecord({ partialTurn: 'x'.repeat(MAX_PARTIAL_TURN_CHARS + 1) });
		const result = validateGateRecordForResume(record);
		expect(result).toEqual({ ok: false, reason: '恢复失败：轮次快照超限' });
	});

	it('空 parts 载荷降级', () => {
		const result = validateGateRecordForResume(
			makeRecord({ partialTurn: '{"_asyncAssistant":1,"v":1,"parts":[]}' }),
		);
		expect(result).toEqual({ ok: false, reason: '恢复失败：轮次快照损坏' });
	});
});

describe('refreshPendingGateRecords', () => {
	/** 完整轮次序列化（含工具块的刷新基线） */
	const fullTurn = JSON.stringify({
		_asyncAssistant: 1,
		v: 1,
		parts: [
			{ type: 'tool', toolUseId: 'tu1', name: 'write_file', args: { relPath: 'a.txt' }, result: '', success: false },
		],
	});

	it('覆写未中断记录的 partialTurn 并返回新数组（原记录不可变）', () => {
		const record = makeRecord();
		const out = refreshPendingGateRecords([record], fullTurn);
		expect(out).not.toBeNull();
		expect(out?.[0].partialTurn).toBe(fullTurn);
		// info 原记录保持不变（不可变更新，防观察者闭包共享引用被意外改写）
		expect(record.partialTurn).toBe('{"_asyncAssistant":1,"v":1,"parts":[]}');
	});

	it('interrupted-only 列表视为无变化返回 null（无活门可刷新）', () => {
		const record = makeRecord({ interrupted: true });
		expect(refreshPendingGateRecords([record], fullTurn)).toBeNull();
	});

	it('全部记录与刷新值相同时返回 null（无变化不落盘）', () => {
		const record = makeRecord({ partialTurn: fullTurn });
		expect(refreshPendingGateRecords([record], fullTurn)).toBeNull();
	});

	it('空列表返回 null（无挂起门时工具调用刷新早退）', () => {
		expect(refreshPendingGateRecords([], fullTurn)).toBeNull();
	});

	it('刷新值超限时返回 null（保留原值，续跑校验按原快照判定）', () => {
		const record = makeRecord();
		const overLimit = 'x'.repeat(MAX_PARTIAL_TURN_CHARS + 1);
		expect(refreshPendingGateRecords([record], overLimit)).toBeNull();
	});

	it('混合场景：差异记录覆写，相同与 interrupted 记录保持原引用', () => {
		const stale = makeRecord({ id: 'ta:t1:100:0' });
		const same = makeRecord({ id: 'ui:t1:101:0', kind: 'user_input', partialTurn: fullTurn, request: { requestId: 'ui:t1:101:0' } });
		const restored = makeRecord({ id: 'pq:t1:102:0', kind: 'plan_question', interrupted: true, request: { questionId: 'pq:t1:102:0' } });
		const out = refreshPendingGateRecords([stale, same, restored], fullTurn);
		expect(out).not.toBeNull();
		expect(out?.[0].partialTurn).toBe(fullTurn);
		// info 无差异与恢复态记录保持原引用（最小写入面，恢复态快照不被活轮改写）
		expect(out?.[1]).toBe(same);
		expect(out?.[2]).toBe(restored);
	});
});

describe('evaluateGateResumeEntry', () => {
	it('轮次冲突返回 conflict-remount（调用方重挂记录防门丢失）', () => {
		expect(
			evaluateGateResumeEntry(makeRecord(), { turnRunning: true, threadKnown: true }),
		).toEqual({ action: 'conflict-remount' });
	});

	it('线程缺失返回 reject resume-thread-missing（不重挂防孤儿键复活）', () => {
		expect(
			evaluateGateResumeEntry(makeRecord(), { turnRunning: false, threadKnown: false }),
		).toEqual({ action: 'reject', error: 'resume-thread-missing' });
	});

	it('降级灰态记录返回 reject gate-degraded（后端拒绝灰态门续跑）', () => {
		const degraded = makeRecord({
			interrupted: true,
			interruptedReason: '恢复失败：轮次快照损坏',
		});
		expect(
			evaluateGateResumeEntry(degraded, { turnRunning: false, threadKnown: true }),
		).toEqual({ action: 'reject', error: 'gate-degraded' });
	});

	it('恢复态门（仅 interrupted 无 reason）正常放行', () => {
		const restored = makeRecord({ interrupted: true });
		expect(
			evaluateGateResumeEntry(restored, { turnRunning: false, threadKnown: true }),
		).toEqual({ action: 'proceed' });
	});

	it('活门记录（无恢复标注）正常放行', () => {
		expect(
			evaluateGateResumeEntry(makeRecord(), { turnRunning: false, threadKnown: true }),
		).toEqual({ action: 'proceed' });
	});
});

describe('shouldFlushGateRefresh', () => {
	it('从未刷过（lastFlushAt=0）立即落盘', () => {
		expect(shouldFlushGateRefresh(1000, 0, 800)).toBe(true);
	});

	it('距上次落盘不足间隔跳过（节流窗口内不写盘）', () => {
		expect(shouldFlushGateRefresh(1000, 500, 800)).toBe(false);
	});

	it('距上次落盘达到间隔恢复落盘', () => {
		expect(shouldFlushGateRefresh(1000, 200, 800)).toBe(true);
	});
});

describe('runGateToolResume', () => {
	/** 构造待续工具块（工具审批门基线） */
	function makePendingPart(): ReturnType<typeof findPendingToolPart> {
		const raw = JSON.stringify({
			_asyncAssistant: 1,
			v: 1,
			parts: [
				{ type: 'text', text: 'a' },
				{ type: 'tool', toolUseId: 'tu1', name: 'write_file', args: { relPath: 'a.txt' }, result: '', success: false },
			],
		});
		return findPendingToolPart(parseAgentAssistantPayload(raw)!);
	}

	/** 构造注入依赖（假工具表 + jest 探针） */
	function makeIo(overrides: {
		toolset?: Record<string, { execute?: (input: unknown) => Promise<unknown> } | undefined>;
		execute?: (input: unknown) => Promise<unknown>;
	}) {
		const fillResult = jest.fn();
		const finishTurn = jest.fn();
		const onDegraded = jest.fn();
		const io = {
			record: makeRecord(),
			pendingPart: makePendingPart()!,
			response: { kind: 'tool_approval', approved: true } as const,
			turnBuilder: { fillResult } as unknown as Parameters<typeof replayPartsIntoBuilder>[0],
			interaction: { threadId: 't1' },
			buildToolset: jest.fn().mockResolvedValue(
				overrides.toolset ?? { write_file: { execute: overrides.execute } },
			),
			extractResultText: (raw: unknown) =>
				typeof raw === 'object' && raw !== null && 'resultText' in raw
					? String((raw as { resultText: unknown }).resultText)
					: String(raw),
			onDegraded,
			finishTurn,
		};
		return { io, fillResult, finishTurn, onDegraded };
	}

	it('approved：执行工具 → fillResult 成功回填 → finishTurn → ok', async () => {
		const { io, fillResult, finishTurn, onDegraded } = makeIo({
			execute: jest.fn().mockResolvedValue({ resultText: 'ok: created' }),
		});
		const out = await runGateToolResume(io);
		expect(out).toEqual({ ok: true });
		expect(fillResult).toHaveBeenCalledWith('tu1', 'ok: created', true);
		expect(finishTurn).toHaveBeenCalledTimes(1);
		expect(onDegraded).not.toHaveBeenCalled();
	});

	it('error: 前缀结果按失败回填但仍落库 ok（拒绝/失败语义）', async () => {
		const { io, fillResult, finishTurn } = makeIo({
			execute: jest.fn().mockResolvedValue({ resultText: 'error: 用户拒绝执行' }),
		});
		const out = await runGateToolResume(io);
		expect(out).toEqual({ ok: true });
		expect(fillResult).toHaveBeenCalledWith('tu1', 'error: 用户拒绝执行', false);
		expect(finishTurn).toHaveBeenCalledTimes(1);
	});

	it('工具缺失：降级重挂并返回 resume-tool-missing（不 finishTurn）', async () => {
		const { io, finishTurn, onDegraded } = makeIo({ toolset: {} });
		const out = await runGateToolResume(io);
		expect(out).toEqual({ ok: false, error: 'resume-tool-missing' });
		expect(onDegraded).toHaveBeenCalledTimes(1);
		expect(onDegraded.mock.calls[0][1]).toContain('工具上下文缺失');
		expect(finishTurn).not.toHaveBeenCalled();
	});

	it('工具抛非预期异常：降级重挂并返回 resume-tool-execute-failed（不向上抛出）', async () => {
		const { io, finishTurn, onDegraded } = makeIo({
			execute: jest.fn().mockRejectedValue(new TypeError('boom')),
		});
		const out = await runGateToolResume(io);
		expect(out).toEqual({ ok: false, error: 'resume-tool-execute-failed' });
		expect(onDegraded).toHaveBeenCalledTimes(1);
		expect(onDegraded.mock.calls[0][1]).toContain('工具执行异常');
		expect(onDegraded.mock.calls[0][1]).toContain('boom');
		expect(finishTurn).not.toHaveBeenCalled();
	});
});

describe('reconcilePendingInteractions 子任务门降级', () => {
	it('agentId 记录对账时直接灰态（重启后子任务门不支持续跑，防执行对象错位）', () => {
		const snapshot = {
			pendingInteractions: {
				t1: [makeRecord({ agentId: 'agent-x' })],
			},
		};
		reconcilePendingInteractions(snapshot, (id) => id === 't1', () => new Set());
		const out = snapshot.pendingInteractions.t1[0];
		expect(out.interrupted).toBe(true);
		expect(out.interruptedReason).toContain('子任务');
	});

	it('无 agentId 的 chat 恢复门仅标记 interrupted（可两段式续跑）', () => {
		const snapshot = {
			pendingInteractions: {
				t1: [makeRecord()],
			},
		};
		reconcilePendingInteractions(snapshot, (id) => id === 't1', () => new Set());
		const out = snapshot.pendingInteractions.t1[0];
		expect(out.interrupted).toBe(true);
		expect(out.interruptedReason).toBeUndefined();
	});
});

describe('buildGateResumeResponse data 归一化', () => {
	it('保留字符串/数字/字符串数组，剔除对象与空值（畸形快照/RPC 载荷防御）', () => {
		const out = buildGateResumeResponse('user_input', {
			data: { a: 'ok', b: 123, c: { d: 1 }, d: null, e: ['x', ''] },
		});
		expect(out).toEqual({
			kind: 'user_input',
			data: { a: 'ok', b: 123, e: ['x'] },
		});
	});

	it('data 为数组或原始值时退化为空表', () => {
		expect(buildGateResumeResponse('user_input', { data: ['x'] })).toEqual({
			kind: 'user_input',
			data: {},
		});
		expect(buildGateResumeResponse('user_input', { data: 'bad' })).toEqual({
			kind: 'user_input',
			data: {},
		});
	});
});
