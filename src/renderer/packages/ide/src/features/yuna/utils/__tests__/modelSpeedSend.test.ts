// info 发送模型 id 速度后缀拼接测试（per-model 速度表 → chat:send modelId）
import type { ModelSpeedId } from '../../../../../../agent-chat/src/vendor/shared/ai/modelSpeedCapability';
import { resolveSendModelIdWithSpeed, peekModelSpeedSuffix } from '../../../../../../agent-chat/src/utils/modelSpeedSend';

describe('peekModelSpeedSuffix', () => {
	it('精确识别合法速度尾段', () => {
		expect(peekModelSpeedSuffix('entry-1:fast')).toBe('fast');
		expect(peekModelSpeedSuffix('entry-1:ultrafast')).toBe('ultrafast');
		expect(peekModelSpeedSuffix('entry-1:slow')).toBe('slow');
		expect(peekModelSpeedSuffix('entry-1:std')).toBe('std');
	});

	it('无后缀或非法尾段返回 undefined', () => {
		expect(peekModelSpeedSuffix('entry-1')).toBeUndefined();
		expect(peekModelSpeedSuffix('entry-1:high')).toBeUndefined();
		expect(peekModelSpeedSuffix('entry-1:')).toBeUndefined();
		expect(peekModelSpeedSuffix('qwen3:8b:fast')).toBe('fast');
	});
});

describe('resolveSendModelIdWithSpeed', () => {
	/** 测试用 per-model 速度表 */
	const table: Record<string, ModelSpeedId> = { 'entry-1': 'fast', 'entry-2': 'std' };

	it('速度表命中时追加 :<speed> 后缀', () => {
		expect(resolveSendModelIdWithSpeed('entry-1', table)).toBe('entry-1:fast');
		// info std 显式档同样拼接（主进程 MODEL_SPEED_TIERS.std → none）
		expect(resolveSendModelIdWithSpeed('entry-2', table)).toBe('entry-2:std');
	});

	it('未配置速度的模型原样透传', () => {
		expect(resolveSendModelIdWithSpeed('entry-3', table)).toBe('entry-3');
		expect(resolveSendModelIdWithSpeed('entry-1', undefined)).toBe('entry-1');
	});

	it('per-message 速度后缀优先：已带合法后缀不覆盖', () => {
		expect(resolveSendModelIdWithSpeed('entry-1:slow', table)).toBe('entry-1:slow');
	});

	it('effort 后缀（非速度尾段）非表键：原样透传（主进程仅剥离速度后缀）', () => {
		expect(resolveSendModelIdWithSpeed('entry-1:high', table)).toBe('entry-1:high');
	});

	it('空串与非法表值原样透传', () => {
		expect(resolveSendModelIdWithSpeed('', table)).toBe('');
		expect(resolveSendModelIdWithSpeed('entry-1', { 'entry-1': 'bogus' } as unknown as Record<string, ModelSpeedId>)).toBe('entry-1');
	});
});
