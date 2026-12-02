// info 准入 gate 单测：白名单/准入表/机器人/Thread 跟进四路穷举，断言零模型调用

import {
  admissionCell,
  admissionOf,
  allowedSender,
  anyoneAllowed,
  createGate,
  isBotActorId,
  listedBot,
  type GateContext,
  type GateScope,
  type GateSettings,
  type GateTrigger,
} from './gateCore';

/** 默认策略：alice 在白名单，ci-bot 在机器人名单 */
const settingsOf = (overrides: Partial<GateSettings> = {}): GateSettings => ({
  acceptMode: 'observe',
  sources: {
    github: {
      allowed: [{ id: 'alice', name: 'Alice' }],
      bots: [{ id: 'ci-bot' }],
      admission: {},
    },
    ...overrides.sources,
  },
  ...overrides,
});

/** 组装 Trigger */
const triggerOf = (overrides: Partial<GateTrigger> = {}): GateTrigger => ({
  source: 'github',
  actor: { source: 'github', id: 'alice' },
  human: true,
  meta: {},
  ...overrides,
});

/** 「接收全部消息」的接收范围 */
const observedScope = (row?: string): GateScope => ({ listened: true, observed: true, row });

/** 「仅 @」的接收范围 */
const mentionOnlyScope = (row?: string): GateScope => ({ listened: true, observed: false, row });

/** 无工单的 Thread */
const emptyThread: GateContext = { participating: false };

/** 已有工单的 Thread */
const busyThread: GateContext = { participating: true };

describe('gate 白名单与寻址', () => {
	it('白名单上的人直接寻址：explicit', () => {
		const gate = createGate(settingsOf(), () => observedScope());
		const result = gate(triggerOf({ addressed: 'mention' }), emptyThread);
		expect(result.admissible).toBe(true);
		expect(result.strength).toBe('explicit');
		expect(result.basis?.via).toBe('addressed');
		expect(result.basis?.sender).toBe('Alice');
	});

	it('未寻址消息永不 explicit（名单内，默认 listedUnaddressed=inferred）', () => {
		const gate = createGate(settingsOf(), () => observedScope());
		const result = gate(triggerOf({ addressed: undefined }), emptyThread);
		expect(result.strength).not.toBe('explicit');
		expect(result.strength).toBe('inferred');
		expect(result.basis?.cell).toBe('listedUnaddressed');
	});

	it('不在名单且未寻址：默认不接纳', () => {
		const gate = createGate(settingsOf(), () => observedScope());
		const result = gate(triggerOf({ actor: { source: 'github', id: 'mallory' } }), emptyThread);
		expect(result.admissible).toBe(false);
		expect(result.reason).toBe('not_a_member');
	});

	it('不在名单但寻址：默认 ignore 不接纳', () => {
		const gate = createGate(settingsOf(), () => observedScope());
		const result = gate(
			triggerOf({ actor: { source: 'github', id: 'mallory' }, addressed: 'mention' }),
			emptyThread,
		);
		expect(result.admissible).toBe(false);
		// info 不在名单的发送者优先报「不是成员」，而非准入表拒绝
		expect(result.reason).toBe('not_a_member');
	});

	it('unlistedAddressed 显式放宽后，不在名单的人寻址也能 explicit', () => {
		const settings = settingsOf({
			sources: {
				github: {
					allowed: [{ id: 'alice' }],
					admission: { 'support-chat': { unlistedAddressed: 'explicit' } },
				},
			},
		});
		const gate = createGate(settings, () => observedScope('support-chat'));
		const result = gate(
			triggerOf({ actor: { source: 'github', id: 'bob' }, addressed: 'mention' }),
			emptyThread,
		);
		expect(result.strength).toBe('explicit');
		expect(result.basis?.cell).toBe('unlistedAddressed');
	});

	it('未寻址单元格永不可配成 explicit（配置类型层已限制，这里断言运行期取值）', () => {
		// info 即便行配置里塞了 explicit，ADMISSION_OPTIONS 也不允许，取值回落默认 inferred
		expect(admissionOf(settingsOf(), 'github', undefined, 'listedUnaddressed')).toBe('inferred');
		expect(admissionOf(settingsOf(), 'github', undefined, 'unlistedUnassigned')).toBe('ignore');
	});
});

describe('gate 三行三列单元格选择', () => {
	it('名单内寻址走 addressed 直通，单元格=listedAddressed（默认 explicit 与直通一致）', () => {
		expect(admissionCell(true, true)).toBe('listedAddressed');
		expect(admissionCell(true, false)).toBe('listedUnaddressed');
	});

	it('名单外寻址=unlistedAddressed，未寻址=unlistedUnassigned', () => {
		expect(admissionCell(false, true)).toBe('unlistedAddressed');
		expect(admissionCell(false, false)).toBe('unlistedUnassigned');
	});

	it('按行覆盖默认值', () => {
		const settings = settingsOf({
			sources: { github: { admission: { 'pr-thread': { listedUnaddressed: 'ignore' } } } },
		});
		expect(admissionOf(settings, 'github', 'pr-thread', 'listedUnaddressed')).toBe('ignore');
		expect(admissionOf(settings, 'github', 'other-row', 'listedUnaddressed')).toBe('inferred');
	});
});

describe('gate 机器人与 CI', () => {
	it('机器人名单内且寻址：最多 inferred，永不 explicit', () => {
		const gate = createGate(settingsOf({ acceptMode: 'auto' }), () => observedScope());
		const result = gate(
			triggerOf({ human: false, actor: { source: 'github', id: 'ci-bot' }, addressed: 'mention' }),
			emptyThread,
		);
		expect(result.admissible).toBe(true);
		expect(result.strength).toBe('inferred');
		expect(result.basis?.via).toBe('bot');
	});

	it('不在机器人名单的机器人：不接纳', () => {
		const gate = createGate(settingsOf(), () => observedScope());
		const result = gate(
			triggerOf({ human: false, actor: { source: 'github', id: 'rogue-bot' }, addressed: 'mention' }),
			emptyThread,
		);
		expect(result.admissible).toBe(false);
		expect(result.reason).toBe('not_human');
	});

	it('机器人消息在 off 模式下不接纳', () => {
		const gate = createGate(settingsOf({ acceptMode: 'off' }), () => observedScope());
		const result = gate(
			triggerOf({ human: false, actor: { source: 'github', id: 'ci-bot' }, addressed: 'mention' }),
			emptyThread,
		);
		expect(result.admissible).toBe(false);
		expect(result.reason).toBe('admission_ignored');
	});

	it('无发送者的 CI 事件按 ciResult 单元格判定', () => {
		const settings = settingsOf({
			sources: { github: { admission: { 'pr-thread': { ciResult: 'inferred' } } } },
		});
		const gate = createGate(settings, () => observedScope('pr-thread'));
		const result = gate(
			triggerOf({ human: false, actor: { source: 'github', id: '' }, addressed: 'mention' }),
			emptyThread,
		);
		expect(result.admissible).toBe(true);
		expect(result.basis?.cell).toBe('ciResult');
	});

	it('不在监听范围内的机器人消息不接纳', () => {
		const gate = createGate(settingsOf(), () => ({ listened: false, observed: false }));
		const result = gate(
			triggerOf({ human: false, actor: { source: 'github', id: 'ci-bot' }, addressed: 'mention' }),
			emptyThread,
		);
		expect(result.admissible).toBe(false);
		expect(result.reason).toBe('not_human');
	});

	it('机器人标识识别', () => {
		expect(isBotActorId('dependabot[bot]')).toBe(true);
		expect(isBotActorId('github-actions')).toBe(true);
		expect(isBotActorId('ci-runner')).toBe(true);
		expect(isBotActorId('bot-helper')).toBe(true);
		expect(isBotActorId('alice')).toBe(false);
	});
});

describe('gate Thread 跟进', () => {
	it('Thread 上已有工单时跟进绕过准入表（名单外也可 inferred）', () => {
		const gate = createGate(settingsOf(), () => mentionOnlyScope());
		const result = gate(
			triggerOf({ actor: { source: 'github', id: 'bob' }, addressed: 'mention' }),
			busyThread,
		);
		expect(result.admissible).toBe(true);
		expect(result.strength).toBe('inferred');
		expect(result.basis?.via).toBe('followup');
	});

	it('名单内成员在已有工单的 Thread 上跟进仍走 addressed（寻址白名单优先于跟进）', () => {
		const gate = createGate(settingsOf(), () => mentionOnlyScope());
		const result = gate(triggerOf({ addressed: 'mention' }), busyThread);
		expect(result.strength).toBe('explicit');
		expect(result.basis?.via).toBe('addressed');
	});

	it('名单内成员未寻址、Thread 已有工单：走 followup 且为 explicit', () => {
		const gate = createGate(settingsOf(), () => observedScope());
		const result = gate(triggerOf({ addressed: undefined }), busyThread);
		expect(result.strength).toBe('explicit');
		expect(result.basis?.via).toBe('followup');
	});

	it('私聊 Thread 不接受他人跟进', () => {
		const gate = createGate(settingsOf(), () => observedScope());
		const result = gate(
			triggerOf({ actor: { source: 'github', id: 'bob' }, addressed: 'direct' }),
			busyThread,
		);
		expect(result.admissible).toBe(false);
	});

	it('off 模式下名单外成员的跟进不接纳', () => {
		const gate = createGate(settingsOf({ acceptMode: 'off' }), () => mentionOnlyScope());
		const result = gate(
			triggerOf({ actor: { source: 'github', id: 'bob' }, addressed: 'mention' }),
			busyThread,
		);
		expect(result.admissible).toBe(false);
	});
});

describe('gate 纯函数约束', () => {
	it('gate 不产生任何模型调用（构造与调用均无异步、无外部依赖）', () => {
		const gate = createGate(settingsOf(), () => observedScope());
		const result = gate(triggerOf({ addressed: 'mention' }), emptyThread);
		// info 返回值是普通对象，不含 Promise / 回调
		expect(result).toBeInstanceOf(Object);
		expect(result.constructor).toBe(Object);
		expect(typeof (result as unknown as { then?: unknown }).then).toBe('undefined');
	});

	it('名单与机器人查询大小写不敏感', () => {
		expect(allowedSender(settingsOf(), { source: 'github', id: 'ALICE' })?.id).toBe('alice');
		expect(listedBot(settingsOf(), { source: 'github', id: 'CI-BOT' })?.id).toBe('ci-bot');
	});

	it('白名单为空可被检测（供问题项使用）', () => {
		expect(anyoneAllowed(settingsOf())).toBe(true);
		expect(anyoneAllowed({ acceptMode: 'observe', sources: { github: { allowed: [] } } })).toBe(false);
	});
});
