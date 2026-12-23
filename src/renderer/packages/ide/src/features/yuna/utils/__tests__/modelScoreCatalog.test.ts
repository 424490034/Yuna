/**
 * 模型评分索引测试：名称归一、请求名/展示名优先级、别名冲突与日期快照歧义。
 */

import {
	createModelScoreIndex,
	normalizeModelScoreKey,
	resolveModelScore,
	type ModelScoreCatalogV1,
} from '../modelScoreCatalog';

/** 构造测试用评分目录 */
function catalog(overrides: Partial<ModelScoreCatalogV1> = {}): ModelScoreCatalogV1 {
	return {
		version: 1,
		generatedAt: '2026-12-23',
		entries: [],
		...overrides,
	};
}

describe('normalizeModelScoreKey', () => {
	it.each([
		['deepseek-ai/DeepSeek-V4.1-Flash', 'deepseek-v4-1-flash'],
		['deepseek/deepseek-v4.1-flash:free', 'deepseek-v4-1-flash'],
		['global.zai.glm-5.3:thinking', 'glm-5-3'],
		['TEE/z-ai/glm-5.3', 'glm-5-3'],
		['glm-5.3-flash:batch', 'glm-5-3-flash'],
		['  openai/gpt-5.4 [1m]  ', 'gpt-5-4'],
	])('归一 %s 为 %s', (raw, expected) => {
		expect(normalizeModelScoreKey(raw)).toBe(expected);
	});

	it('保留真实版本与家族差异', () => {
		expect(normalizeModelScoreKey('deepseek-v4.1-flash')).not.toBe(normalizeModelScoreKey('deepseek-v4.1-flash-1017'));
		expect(normalizeModelScoreKey('glm-5.3-flash')).not.toBe(normalizeModelScoreKey('glm-5.3'));
	});
});

describe('createModelScoreIndex / resolveModelScore', () => {
	it('请求名优先于展示名，请求名查不到时才用展示名兜底', () => {
		const index = createModelScoreIndex(
			catalog({
				entries: [
					{ model: 'model-a', intelligence: 50, speed: 100 },
					{ model: 'model-b', intelligence: 40, speed: 80 },
				],
			}),
		);
		expect(index.resolve({ requestName: 'model-a', displayName: 'model-b' })).toEqual({ intelligence: 50, speed: 100 });
		expect(index.resolve({ requestName: 'unknown', displayName: 'model-b' })).toEqual({ intelligence: 40, speed: 80 });
		expect(index.resolve({ requestName: 'unknown', displayName: 'also-unknown' })).toBeUndefined();
	});

	it('能按命名空间、路由标记、点号与包装前缀匹配', () => {
		const index = createModelScoreIndex(
			catalog({
				entries: [
					{
						model: 'deepseek-v4.1-flash',
						aliases: ['deepseek-ai/DeepSeek-V4.1-Flash'],
						intelligence: 32.4,
						speed: 233.7,
					},
					{ model: 'glm-5.3', intelligence: 31.6, speed: 84.3 },
				],
			}),
		);
		expect(index.resolve({ requestName: 'deepseek/deepseek-v4.1-flash:free' })).toEqual({
			intelligence: 32.4,
			speed: 233.7,
		});
		expect(index.resolve({ requestName: 'global.zai.glm-5.3:thinking' })).toEqual({ intelligence: 31.6, speed: 84.3 });
		expect(index.resolve({ requestName: 'TEE/z-ai/glm-5.3' })).toEqual({ intelligence: 31.6, speed: 84.3 });
	});

	it('同一别名的不同分数标记为歧义并拒绝猜测', () => {
		const index = createModelScoreIndex(
			catalog({
				entries: [
					{ model: 'alias-a', aliases: ['shared'], intelligence: 10, speed: 1 },
					{ model: 'alias-b', aliases: ['shared'], intelligence: 20, speed: 2 },
				],
			}),
		);
		expect(index.resolve({ requestName: 'shared' })).toBeUndefined();
		expect(index.resolve({ requestName: 'alias-a' })).toEqual({ intelligence: 10, speed: 1 });
	});

	it('无分版本不从基础名继承，历史快照也不反向填充日期版本', () => {
		const index = createModelScoreIndex(
			catalog({
				entries: [{ model: 'dated-model-20260101', intelligence: 30, speed: 12 }],
			}),
		);
		expect(index.resolve({ requestName: 'dated-model-20260101' })).toEqual({ intelligence: 30, speed: 12 });
		expect(index.resolve({ requestName: 'dated-model-20260202' })).toBeUndefined();
	});

	it('裸名只在唯一日期快照时继承评分，多个快照不猜测', () => {
		const single = createModelScoreIndex(
			catalog({ entries: [{ model: 'solo-20260101', intelligence: 30, speed: 12 }] }),
		);
		expect(single.resolve({ requestName: 'solo' })).toEqual({ intelligence: 30, speed: 12 });

		const multiple = createModelScoreIndex(
			catalog({
				entries: [
					{ model: 'many-20260101', intelligence: 30, speed: 12 },
					{ model: 'many-20260202', intelligence: 40, speed: 20 },
				],
			}),
		);
		expect(multiple.resolve({ requestName: 'many' })).toBeUndefined();
	});

	it('目录里没有的模型返回 undefined', () => {
		const index = createModelScoreIndex(
			catalog({ entries: [{ model: 'known', intelligence: 10, speed: 20 }] }),
		);
		expect(index.resolve({ requestName: 'e2e-mock' })).toBeUndefined();
		expect(index.resolve({ requestName: 'hy4-flash' })).toBeUndefined();
	});
});

describe('内置评分快照', () => {
	it('已收录常见模型并且仍未收录的模型不伪造分数', () => {
		expect(resolveModelScore({ requestName: 'deepseek-v4.1-flash' })).toMatchObject({ intelligence: 32.4 });
		expect(resolveModelScore({ requestName: 'deepseek-v4.1-flash' })?.speed).toBeGreaterThan(0);
		expect(resolveModelScore({ requestName: 'glm-5.3' })).toMatchObject({ intelligence: 31.6 });
		expect(resolveModelScore({ requestName: 'glm-5.3-flash' })).toMatchObject({ intelligence: 27.7 });
		expect(resolveModelScore({ requestName: 'e2e-mock' })).toBeUndefined();
		expect(resolveModelScore({ requestName: 'hy4-flash' })).toBeUndefined();
	});
});
