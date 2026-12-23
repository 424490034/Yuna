/**
 * openClawModelPickerCore.test — 平台提供商模型选择纯逻辑测试
 */
import {
	addOpenClawModel,
	buildOpenClawDiscoverProvider,
	buildOpenClawModelOptions,
	buildOpenClawModelSourceKey,
	filterOpenClawModelOptions,
	normalizeOpenClawModels,
	parseOpenClawModelDiscoveryResult,
	removeOpenClawModel,
	resolveOpenClawParadigm,
	toggleOpenClawModel,
} from '../../../../../../agent-chat/src/utils/openClawModelPickerCore';

/** 验证模型列表规范化保留顺序并去重去空白 */
describe('normalizeOpenClawModels', () => {
	it('按原顺序去空白、去空项、去重', () => {
		expect(normalizeOpenClawModels([' gpt-4o ', '', 'claude', 'gpt-4o', '   '])).toEqual([
			'gpt-4o',
			'claude',
		]);
		expect(normalizeOpenClawModels(undefined)).toEqual([]);
	});
});

/** 验证模型发现响应解析 */
describe('parseOpenClawModelDiscoveryResult', () => {
	it('过滤无效条目并解析展示名与提示', () => {
		expect(
			parseOpenClawModelDiscoveryResult({
				ok: true,
				models: [
					{ id: ' gpt-4o ', displayName: ' GPT-4o ' },
					{ id: 'gpt-4o' },
					{ id: '' },
					{ id: 123 },
				],
				message: '已展示缓存',
			}),
		).toEqual({
			ok: true,
			models: [{ id: 'gpt-4o', displayName: 'GPT-4o' }],
			message: '已展示缓存',
		});
	});

	it('失败响应保留后端错误信息', () => {
		expect(parseOpenClawModelDiscoveryResult({ ok: false, message: '认证失败' })).toEqual({
			ok: false,
			error: '认证失败',
		});
		expect(parseOpenClawModelDiscoveryResult(null)).toEqual({ ok: false, error: '' });
	});
});

/** 验证来源键与协议映射 */
describe('buildOpenClawModelSourceKey / resolveOpenClawParadigm', () => {
	it('URL / API Key / 协议任一变化即产生不同来源键', () => {
		const base = { baseUrl: 'https://api.example.com/v1', apiKey: 'sk-1', apiProtocol: 'openai-completions' };
		const key = buildOpenClawModelSourceKey(base);
		expect(buildOpenClawModelSourceKey({ ...base, baseUrl: 'https://api.example.com/v1/' })).toBe(key);
		expect(buildOpenClawModelSourceKey({ ...base, baseUrl: 'https://other.example.com/v1' })).not.toBe(key);
		expect(buildOpenClawModelSourceKey({ ...base, apiKey: 'sk-2' })).not.toBe(key);
		expect(buildOpenClawModelSourceKey({ ...base, apiProtocol: 'anthropic-messages' })).not.toBe(key);
	});

	it('协议映射到请求范式', () => {
		expect(resolveOpenClawParadigm('anthropic-messages')).toBe('anthropic');
		expect(resolveOpenClawParadigm('openai-completions')).toBe('openai-compatible');
		expect(resolveOpenClawParadigm('openai-responses')).toBe('openai-compatible');
		expect(resolveOpenClawParadigm('google-gemini')).toBe('gemini');
	});

	it('发现请求使用独立缓存键并透传当前表单凭证', () => {
		const input = {
			accountId: 'acc-1',
			baseUrl: ' https://api.example.com/v1 ',
			apiKey: 'sk-test',
			apiProtocol: 'anthropic-messages',
		};
		const provider = buildOpenClawDiscoverProvider(input);
		expect(provider).toMatchObject({
			displayName: '',
			paradigm: 'anthropic',
			apiKey: 'sk-test',
			baseURL: 'https://api.example.com/v1',
		});
		expect(provider.id).toMatch(/^openclaw-form:acc-1:/);
		expect(buildOpenClawDiscoverProvider({ ...input, apiKey: 'sk-other' }).id).not.toBe(provider.id);
	});
});

/** 验证候选模型与已选（含自定义）模型的合并 */
describe('buildOpenClawModelOptions', () => {
	it('拉取列表在前，不在列表中的已选模型按选择顺序追加为自定义项', () => {
		const options = buildOpenClawModelOptions(
			[{ id: 'a', displayName: 'A' }, { id: 'b' }],
			['custom-x', 'b', 'custom-y'],
		);
		expect(options).toEqual([
			{ id: 'a', displayName: 'A', custom: false },
			{ id: 'b', custom: false },
			{ id: 'custom-x', custom: true },
			{ id: 'custom-y', custom: true },
		]);
	});
});

/** 验证搜索过滤与选择操作 */
describe('filterOpenClawModelOptions / 选择操作', () => {
	const options = buildOpenClawModelOptions(
		[{ id: 'gpt-4o', displayName: 'GPT-4o' }, { id: 'deepseek-chat' }],
		[],
	);

	it('按 id 或展示名忽略大小写搜索', () => {
		expect(filterOpenClawModelOptions(options, 'GPT').map((item) => item.id)).toEqual(['gpt-4o']);
		expect(filterOpenClawModelOptions(options, 'DEEPSEEK').map((item) => item.id)).toEqual(['deepseek-chat']);
		expect(filterOpenClawModelOptions(options, '  ')).toHaveLength(2);
		expect(filterOpenClawModelOptions(options, '不存在')).toEqual([]);
	});

	it('追加自定义模型：去空白、忽略空项与重复项、保留顺序', () => {
		expect(addOpenClawModel(['a'], '  b  ')).toEqual(['a', 'b']);
		expect(addOpenClawModel(['a'], 'a')).toEqual(['a']);
		expect(addOpenClawModel(['a'], '   ')).toEqual(['a']);
	});

	it('多选切换与移除只影响目标模型', () => {
		expect(toggleOpenClawModel(['a'], 'b')).toEqual(['a', 'b']);
		expect(toggleOpenClawModel(['a', 'b'], 'a')).toEqual(['b']);
		expect(removeOpenClawModel(['a', 'b'], 'a')).toEqual(['b']);
	});
});
