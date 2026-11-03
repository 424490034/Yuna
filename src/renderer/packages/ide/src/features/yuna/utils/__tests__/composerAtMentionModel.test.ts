/**
 * @ 补全「模型与角色」菜单项测试（AH4）：
 * 模型条目 + 辅助角色两路数据源合并；插入文本为 @model:<selector> 标记；
 * 非模型来源不产生模型标记；空数据源不产生任何模型项；
 * 数据源候选判定 hasModelMentionCandidates 决定顶层「模型」入口行展示。
 */
import {
	buildModelAtMenuItems,
	hasModelMentionCandidates,
	isModelMentionInsertText,
	type ModelAtMenuSource,
} from '../composerAtMention';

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
