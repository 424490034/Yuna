/**
 * threadModelOverridePrune 纯函数单测 — 会话级模型覆盖批量清理。
 *
 * 覆盖：失效覆盖清除、有效覆盖保留、未覆盖线程不动、trim 口径、
 * 非法入参防御（非数组/非字符串元素）、无变更返回 false。
 */
import { pruneStaleThreadModelOverrides, type ThreadModelOverrideLike } from '../threadModelOverridePrune';

/** 线程构造（覆盖字段可选） */
function thread(id: string, modelId?: string): ThreadModelOverrideLike {
	return modelId === undefined ? { id } : { id, modelId };
}

describe('pruneStaleThreadModelOverrides', () => {
	it('清除指向失效模型的覆盖，保留有效覆盖与未覆盖线程', () => {
		const threads = [
			thread('t1', 'gone-model'),
			thread('t2', 'kept-model'),
			thread('t3'),
		];
		const changed = pruneStaleThreadModelOverrides(threads, ['kept-model']);
		expect(changed).toBe(true);
		expect(threads[0].modelId).toBeUndefined();
		expect(threads[1].modelId).toBe('kept-model');
		expect(threads[2].modelId).toBeUndefined();
	});

	it('validIds 按 trim 后口径比对（有效列表含空白时仍命中）', () => {
		const threads = [thread('t1', 'model-a')];
		const changed = pruneStaleThreadModelOverrides(threads, [' model-a ']);
		expect(changed).toBe(false);
		expect(threads[0].modelId).toBe('model-a');
	});

	it('validIds 含非字符串元素时防御性忽略', () => {
		const threads = [thread('t1', 'model-a'), thread('t2', 'model-b')];
		const changed = pruneStaleThreadModelOverrides(threads, ['model-a', 123, null, undefined]);
		expect(changed).toBe(true);
		expect(threads[0].modelId).toBe('model-a');
		expect(threads[1].modelId).toBeUndefined();
	});

	it('validIds 非数组时视为空集（全部覆盖视为失效）', () => {
		const threads = [thread('t1', 'model-a')];
		const changed = pruneStaleThreadModelOverrides(threads, 'not-an-array' as unknown as unknown[]);
		expect(changed).toBe(true);
		expect(threads[0].modelId).toBeUndefined();
	});

	it('无失效覆盖时返回 false（调用方据此跳过写盘）', () => {
		const threads = [thread('t1', 'model-a'), thread('t2')];
		const changed = pruneStaleThreadModelOverrides(threads, ['model-a']);
		expect(changed).toBe(false);
	});

	it('空白覆盖串视为失效清除（trim 口径下永不可能命中有效集）', () => {
		const threads = [thread('t1', ''), thread('t2', '   ')];
		const changed = pruneStaleThreadModelOverrides(threads, []);
		expect(changed).toBe(true);
		// info 空串按 falsy 跳过（保持原值），纯空白串被清除
		expect(threads[0].modelId).toBe('');
		expect(threads[1].modelId).toBeUndefined();
	});

	it('平台模型 ocm- 前缀与插件模型 plm- 前缀豁免清理（不在 validIds 也保留）', () => {
		const threads = [thread('t1', 'ocm-x'), thread('t2', 'plm-trae:glm-5.3'), thread('t3', 'gone-model')];
		const changed = pruneStaleThreadModelOverrides(threads, ['kept-model']);
		expect(changed).toBe(true);
		expect(threads[0].modelId).toBe('ocm-x');
		expect(threads[1].modelId).toBe('plm-trae:glm-5.3');
		expect(threads[2].modelId).toBeUndefined();
	});
});
