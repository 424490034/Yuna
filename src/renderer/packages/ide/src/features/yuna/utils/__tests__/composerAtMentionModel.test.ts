/**
 * @ 补全「模型与角色」菜单项测试（AH4）：
 * 模型条目 + 辅助角色两路数据源合并；插入文本为 @model:<selector> 标记；
 * 非模型来源不产生模型标记；空数据源不产生任何模型项；
 * 数据源候选判定 hasModelMentionCandidates 决定顶层「模型」入口行展示。
 */
import {
	buildModelAtMenuItems,
	buildModelSuffixMenuItems,
	filterAtMenuItems,
	hasModelMentionCandidates,
	isModelMentionInsertText,
	resolveModelMentionSuffixQuery,
	type ModelAtMenuSource,
} from '../../../../../../agent-chat/src/utils/composerAtMention';

/** 模型条目 + 角色清单基线 */
function makeSource(overrides: Partial<ModelAtMenuSource> = {}): ModelAtMenuSource {
	return {
		models: [
			{ id: 'gpt-4o', displayName: 'GPT-4o' },
			{ id: 'claude-sonnet', displayName: 'Claude Sonnet' },
		],
		roleModels: { judge: 'judge-model', advisor: 'advisor-model' },
		...overrides,
	};
}

/** 模型条目生成 @model:<id> 标记项（label 为展示名，subtitle 为选择器） */
it('模型条目生成 @model 标记项', () => {
	const items = buildModelAtMenuItems(makeSource());
	const gpt = items.find((it) => it.id === 'model:gpt-4o');
	expect(gpt).toBeDefined();
	expect(gpt?.insertText).toBe('@model:gpt-4o');
	expect(gpt?.label).toBe('GPT-4o');
	expect(gpt?.subtitle).toBe('@model:gpt-4o');
});

/** 角色条目：选择器为其配置的模型 id，label 带角色名 */
it('角色条目生成 @model 标记项', () => {
	const items = buildModelAtMenuItems(makeSource());
	const judge = items.find((it) => it.id === 'role:judge');
	expect(judge).toBeDefined();
	expect(judge?.insertText).toBe('@model:judge-model');
	expect(judge?.subtitle).toContain('judge-model');
});

/** 角色未配置模型 id 时跳过（不产生空选择器项） */
it('未配置模型的角色跳过', () => {
	const items = buildModelAtMenuItems(
		makeSource({ roleModels: { title: '', memory: undefined } })
	);
	expect(items.find((it) => it.id === 'role:title')).toBeUndefined();
	expect(items.find((it) => it.id === 'role:memory')).toBeUndefined();
});

/** 重复选择器去重：模型与角色指向同一模型 id 时只保留先出现的模型项 */
it('重复选择器去重', () => {
	const items = buildModelAtMenuItems(
		makeSource({ roleModels: { judge: 'gpt-4o' } })
	);
	const hits = items.filter((it) => it.insertText === '@model:gpt-4o');
	expect(hits.length).toBe(1);
	expect(hits[0]?.id).toBe('model:gpt-4o');
});

/** 空数据源不产生任何项 */
it('空数据源返回空数组', () => {
	const items = buildModelAtMenuItems(makeSource({ models: [], roleModels: {} }));
	expect(items.length).toBe(0);
});

/** 插入文本识别：@model: 前缀判定（供选中分流与非模型 @ 不误判） */
it('插入文本识别 @model 前缀', () => {
	expect(isModelMentionInsertText('@model:gpt-4o')).toBe(true);
	expect(isModelMentionInsertText('@gpt-4o')).toBe(false);
	expect(isModelMentionInsertText('@Branch')).toBe(false);
	expect(isModelMentionInsertText('@知识库')).toBe(false);
});

/** 有模型或角色候选时判定为真（顶层展示入口行） */
it('hasModelMentionCandidates 有候选时为真', () => {
	expect(hasModelMentionCandidates(makeSource())).toBe(true);
	expect(hasModelMentionCandidates(makeSource({ models: [], roleModels: { judge: 'judge-model' } }))).toBe(true);
});

/** 空数据源与空白候选判定为假（顶层不展示入口行） */
it('hasModelMentionCandidates 无候选时为假', () => {
	expect(hasModelMentionCandidates(makeSource({ models: [], roleModels: {} }))).toBe(false);
	expect(hasModelMentionCandidates(makeSource({ models: [{ id: '  ' }], roleModels: { judge: '' } }))).toBe(false);
});

/** 行内后缀补全数据源（含短 id 与长 id 前缀重叠） */
const suffixModels = [
	{ id: 'glm-5', displayName: 'GLM-5' },
	{ id: 'glm-5-flash', displayName: 'GLM-5 Flash' },
];

describe('resolveModelMentionSuffixQuery 行内后缀解析', () => {
	it('@model: 前缀命中已知模型并拆出待输入修饰段', () => {
		const q = resolveModelMentionSuffixQuery('model:glm-5:fa', suffixModels);
		expect(q?.base).toBe('glm-5');
		expect(q?.typed).toBe('fa');
		expect(q?.fixed).toEqual({});
	});

	it('最长条目 id 优先命中（短 id 前缀重叠不吃掉长 id）', () => {
		const q = resolveModelMentionSuffixQuery('model:glm-5-flash:high:f', suffixModels);
		expect(q?.base).toBe('glm-5-flash');
		expect(q?.fixed).toEqual({ effort: 'high' });
		expect(q?.fixedKind).toBe('effort');
	});

	it('无冒号后缀时不触发行内补全（保持普通查询语义）', () => {
		expect(resolveModelMentionSuffixQuery('model:glm-5', suffixModels)).toBeNull();
	});

	it('未知模型或非法已固定段返回 null（保持字面）', () => {
		expect(resolveModelMentionSuffixQuery('model:nope:fa', suffixModels)).toBeNull();
		expect(resolveModelMentionSuffixQuery('model:glm-5:bogus:fa', suffixModels)).toBeNull();
	});
});

describe('buildModelSuffixMenuItems 后缀补全行', () => {
	it('空 typed 列出 effort 与 speed 行（auto 跳过，effort 在前）', () => {
		const q = resolveModelMentionSuffixQuery('model:glm-5:', suffixModels);
		const items = buildModelSuffixMenuItems(q!);
		const keywords = items.map((it) => it.label.split(' · ')[1]);
		expect(keywords).toEqual(['low', 'medium', 'high', 'max', 'fast', 'ultrafast', 'slow', 'std']);
	});

	it('typed 前缀过滤：fa 仅命中 fast 行', () => {
		const q = resolveModelMentionSuffixQuery('model:glm-5:fa', suffixModels);
		const items = buildModelSuffixMenuItems(q!);
		expect(items.length).toBe(1);
		expect(items[0]?.insertText).toBe('@model:glm-5:fast');
		expect(items[0]?.modelModifiers).toEqual({ speed: 'fast' });
	});

	it('已固定 effort 时只补 speed 行并携带已固定档位', () => {
		const q = resolveModelMentionSuffixQuery('model:glm-5:high:', suffixModels);
		const items = buildModelSuffixMenuItems(q!);
		expect(items.map((it) => it.insertText)).toEqual([
			'@model:glm-5:high:fast',
			'@model:glm-5:high:ultrafast',
			'@model:glm-5:high:slow',
			'@model:glm-5:high:std',
		]);
	});

	it('模型声明不支持的速度不出行（能力投影裁剪）', () => {
		const limited = [{ id: 'glm-5', supportedSpeeds: ['fast', 'std'] as const }];
		const q = resolveModelMentionSuffixQuery('model:glm-5:', limited);
		const items = buildModelSuffixMenuItems(q!);
		const speeds = items
			.filter((it) => it.modelModifiers?.speed)
			.map((it) => it.modelModifiers?.speed);
		expect(speeds).toEqual(['fast', 'std']);
	});
});

describe('顶层查询直接命中模型行', () => {
	it('模型名查询经 filterAtMenuItems 命中模型/角色行（与顶层合并语义一致）', () => {
		const items = buildModelAtMenuItems({
			models: [{ id: 'glm-5', displayName: 'GLM-5' }],
			roleModels: { judge: 'judge-model' },
		});
		const hits = filterAtMenuItems(items, 'glm-5');
		expect(hits.map((it) => it.id)).toEqual(['model:glm-5']);
	});

	it('空 query 时全部模型行可见（模型子视图完整清单）', () => {
		const items = buildModelAtMenuItems({
			models: [{ id: 'glm-5', displayName: 'GLM-5' }],
			roleModels: { judge: 'judge-model' },
		});
		expect(filterAtMenuItems(items, '').length).toBe(2);
	});
});
