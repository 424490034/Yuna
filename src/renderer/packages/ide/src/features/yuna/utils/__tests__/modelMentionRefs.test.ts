// info 模型提及引用（model_mention）wire 序列化 / parts 映射 / 历史回读测试

import {
	deriveContentFromParts,
	partsToSegments,
	segmentsToParts,
} from '../../../../../../agent-chat/src/utils/messageParts';
import {
	segmentsContentKey,
	segmentsToWireText,
	userMessageToSegments,
	wirePlainToSegments,
	type ComposerSegment,
} from '../../../../../../agent-chat/src/utils/composerSegments';

describe('模型提及 segments ↔ parts', () => {
	it('模型段转换为 model_mention_ref part（name 兜底 selector）', () => {
		const segments: ComposerSegment[] = [
			{ id: 's1', kind: 'model_mention', selector: 'gpt-4o', name: 'GPT-4o' },
			{ id: 's2', kind: 'model_mention', selector: 'qwen3' },
		];
		expect(segmentsToParts(segments)).toEqual([
			{ kind: 'model_mention_ref', selector: 'gpt-4o', name: 'GPT-4o' },
			{ kind: 'model_mention_ref', selector: 'qwen3', name: 'qwen3' },
		]);
	});

	it('parts 反向还原为 model_mention 段', () => {
		const parts = [{ kind: 'model_mention_ref' as const, selector: 'claude-x', name: 'Claude' }];
		const segments = partsToSegments(parts);
		expect(segments).toHaveLength(1);
		expect(segments[0]).toMatchObject({ kind: 'model_mention', selector: 'claude-x', name: 'Claude' });
	});

	it('content 缓存派生 @model:<selector> wire（与主进程 token 口径一致）', () => {
		const parts = [{ kind: 'model_mention_ref' as const, selector: 'gpt-4o', name: 'GPT-4o' }];
		expect(deriveContentFromParts(parts)).toBe('@model:gpt-4o');
		const withBody = [
			{ kind: 'model_mention_ref' as const, selector: 'gpt-4o', name: 'GPT-4o' },
			{ kind: 'text' as const, text: '评审这段设计' },
		];
		expect(deriveContentFromParts(withBody)).toBe('@model:gpt-4o 评审这段设计');
	});

	it('内容键与 wire 反映模型提及（名称不参与判等）', () => {
		const a: ComposerSegment[] = [{ id: 'x', kind: 'model_mention', selector: 'gpt-4o', name: 'A' }];
		const b: ComposerSegment[] = [{ id: 'y', kind: 'model_mention', selector: 'gpt-4o', name: 'B' }];
		expect(segmentsContentKey(a)).toBe(segmentsContentKey(b));
		expect(segmentsToWireText(a)).toBe('@model:gpt-4o');
	});
});

describe('wire 回读解析 @model token', () => {
	it('历史 wire 中 @model:<selector> 解析为模型提及段', () => {
		const segments = wirePlainToSegments('用 @model:gpt-4o 评审');
		expect(segments.map((s) => s.kind)).toEqual(['text', 'model_mention', 'text']);
		expect(segments[1]).toMatchObject({ kind: 'model_mention', selector: 'gpt-4o' });
	});

	it('userMessageToSegments 往返：发送 wire 回读还原 chip', () => {
		const original: ComposerSegment[] = [
			{ id: 's1', kind: 'model_mention', selector: 'claude-x', name: 'Claude' },
			{ id: 's2', kind: 'text', text: ' 帮我看下' },
		];
		const wire = segmentsToWireText(original);
		const parsed = userMessageToSegments(wire);
		expect(parsed[0]).toMatchObject({ kind: 'model_mention', selector: 'claude-x' });
		expect(wire).toBe('@model:claude-x 帮我看下');
	});

	it('路径启发式不吞 @model token（@model.ts 文件仍按文件解析）', () => {
		const segments = wirePlainToSegments('看下 @model.ts');
		expect(segments.some((s) => s.kind === 'file' && s.path === 'model.ts')).toBe(true);
	});
});

describe('模型提及修饰后缀 wire 往返', () => {
	it('segmentsToWireText 按 effort→speed 规范顺序写入', () => {
		const wire = segmentsToWireText([
			{ id: 's1', kind: 'model_mention', selector: 'gpt-5', name: 'GPT-5', effort: 'high', speed: 'fast' },
		]);
		expect(wire).toBe('@model:gpt-5:high:fast');
	});

	it('wire 回读还原 effort / speed', () => {
		const segments = wirePlainToSegments('@model:gpt-5:high:fast 处理');
		expect(segments[0]).toMatchObject({
			kind: 'model_mention',
			selector: 'gpt-5',
			effort: 'high',
			speed: 'fast',
		});
	});

	it('含冒号的条目 id 保留、仅剥离后缀', () => {
		const segments = wirePlainToSegments('@model:qwen3:8b:fast');
		expect(segments[0]).toMatchObject({ kind: 'model_mention', selector: 'qwen3:8b', speed: 'fast' });
	});

	it('两种顺序往返结果一致（canonical 化）', () => {
		const a = userMessageToSegments('@model:gpt-5:fast:high 处理');
		const b = userMessageToSegments('@model:gpt-5:high:fast 处理');
		expect(a[0]).toMatchObject({ selector: 'gpt-5', effort: 'high', speed: 'fast' });
		expect(b[0]).toMatchObject({ selector: 'gpt-5', effort: 'high', speed: 'fast' });
	});
});
