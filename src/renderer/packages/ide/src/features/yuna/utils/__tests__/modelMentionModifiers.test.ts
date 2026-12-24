// info 模型提及修饰后缀解析 / 拼装 / 选择器派发测试

import {
	MENTION_EFFORTS,
	MENTION_SPEEDS,
	mentionDispatchSelector,
	parseMentionModifier,
	parseMentionSpeed,
	popMentionModifiers,
	resolveMentionSelector,
	withMentionModifiers,
} from '../../../../../../agent-chat/src/utils/modelMentionModifiers';

describe('词表与单段解析', () => {
	it('effort / speed 词表互不重叠', () => {
		for (const level of MENTION_EFFORTS) {
			expect(MENTION_SPEEDS.includes(level as never)).toBe(false);
		}
	});

	it('parseMentionSpeed 精确与前缀匹配', () => {
		expect(parseMentionSpeed('fast')).toBe('fast');
		expect(parseMentionSpeed('ult')).toBe('ultrafast');
		expect(parseMentionSpeed('s')).toBeUndefined();
		expect(parseMentionSpeed('zzz')).toBeUndefined();
	});

	it('parseMentionModifier 区分 effort / speed / auto', () => {
		expect(parseMentionModifier('high')).toEqual({ kind: 'effort', effort: 'high' });
		expect(parseMentionModifier('auto')).toEqual({ kind: 'effort' });
		expect(parseMentionModifier('fast')).toEqual({ kind: 'speed', speed: 'fast' });
		expect(parseMentionModifier('bogus')).toBeUndefined();
	});
});

describe('withMentionModifiers 规范顺序', () => {
	it('effort 在前、speed 在后', () => {
		expect(withMentionModifiers('gpt', { effort: 'high', speed: 'fast' })).toBe('gpt:high:fast');
		expect(withMentionModifiers('gpt', { speed: 'slow' })).toBe('gpt:slow');
		expect(withMentionModifiers('gpt', {})).toBe('gpt');
	});
});

describe('popMentionModifiers 从右剥离', () => {
	it('剥离两种顺序的后缀', () => {
		expect(popMentionModifiers('gpt:high:fast')).toEqual({
			base: 'gpt',
			modifiers: { effort: 'high', speed: 'fast' },
		});
		expect(popMentionModifiers('gpt:fast:high')).toEqual({
			base: 'gpt',
			modifiers: { effort: 'high', speed: 'fast' },
		});
	});

	it('保留含冒号但不含修饰的条目 id', () => {
		expect(popMentionModifiers('qwen3:8b')).toEqual({ base: 'qwen3:8b', modifiers: {} });
		expect(popMentionModifiers('plm-x:model:fast')).toEqual({
			base: 'plm-x:model',
			modifiers: { speed: 'fast' },
		});
	});
});

describe('resolveMentionSelector 命中已知模型', () => {
	const known = new Set(['gpt', 'qwen3:8b', 'plm-x:model']);
	const isKnown = (candidate: string) => known.has(candidate);

	it('整串命中优先，不吃掉同名后缀', () => {
		const knownWithSpeed = new Set(['gpt:fast']);
		expect(resolveMentionSelector('gpt:fast', (c) => knownWithSpeed.has(c))).toEqual({
			base: 'gpt:fast',
			modifiers: {},
		});
	});

	it('两种顺序均解析到基础选择器', () => {
		expect(resolveMentionSelector('plm-x:model:fast:high', isKnown)).toEqual({
			base: 'plm-x:model',
			modifiers: { effort: 'high', speed: 'fast' },
		});
	});

	it('基础选择器未知时返回 undefined（保持字面）', () => {
		expect(resolveMentionSelector('nope:fast', isKnown)).toBeUndefined();
		expect(resolveMentionSelector('gpt:unknownmod', isKnown)).toBeUndefined();
	});
});

describe('mentionDispatchSelector 丢弃 speed', () => {
	it('保留 effort、删除 speed', () => {
		expect(mentionDispatchSelector('gpt', { effort: 'high', speed: 'fast' })).toBe('gpt:high');
		expect(mentionDispatchSelector('gpt', { speed: 'fast' })).toBe('gpt');
		expect(mentionDispatchSelector('gpt', {})).toBe('gpt');
	});
});
