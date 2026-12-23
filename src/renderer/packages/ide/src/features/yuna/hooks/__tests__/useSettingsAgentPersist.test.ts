/**
 * @jest-environment node
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// info 即时保存链路埋在大型 hook 内，直接挂载成本过高，按源码锚点校验落盘字段
const settingsSource = readFileSync(join(__dirname, '../../../../../../agent-chat/src/hooks', 'useSettings.ts'), 'utf8');
// info 全量保存链路同样按源码锚点校验 agent 白名单
const persistSource = readFileSync(join(__dirname, '..', 'useSettingsPersistence.ts'), 'utf8');

/** 取锚点首次出现的下标，缺失时直接失败便于定位 */
function indexOfOrThrow(anchor: string): number {
	const index = settingsSource.indexOf(anchor);
	expect(index).toBeGreaterThanOrEqual(0);
	return index;
}

describe('设置域即时持久化（agent）', () => {
	it('即时保存 payload 携带能力源覆盖表', () => {
		const start = indexOfOrThrow("persistDomainDebounced('agent', {");
		const end = indexOfOrThrow('const modelPickerItems');
		const block = settingsSource.slice(start, end);
		expect(block).toContain('capabilitySourceOverrides: cleaned.capabilitySourceOverrides,');
	});

	it('即时保存 payload 携带手工技能匹配规则', () => {
		const start = indexOfOrThrow("persistDomainDebounced('agent', {");
		const end = indexOfOrThrow('const modelPickerItems');
		const block = settingsSource.slice(start, end);
		expect(block).toContain('manualSkills: cleaned.manualSkills ?? [],');
	});

	it('即时保存前整包清洗数值字段', () => {
		expect(settingsSource).toContain('const cleaned = sanitizeAgentNumericFields(next);');
	});

	it('即时保存 payload 携带 workpool/provider 并发上限', () => {
		const start = indexOfOrThrow("persistDomainDebounced('agent', {");
		const end = indexOfOrThrow('const modelPickerItems');
		const block = settingsSource.slice(start, end);
		expect(block).toContain('workpoolMaxConcurrency: cleaned.workpoolMaxConcurrency,');
		expect(block).toContain('providerMaxConcurrency: cleaned.providerMaxConcurrency,');
	});
});

describe('设置加载回填（agent）', () => {
	it('加载回填对行为数值字段做整包清洗', () => {
		expect(settingsSource).toContain('setAgentCustomization(sanitizeAgentNumericFields({');
	});
});

describe('设置全量持久化（agent）', () => {
	it('全量保存 payload 携带手工技能匹配规则', () => {
		expect(persistSource).toContain('manualSkills: agentCustomization.manualSkills ?? [],');
	});

	it('全量保存前整包清洗数值字段', () => {
		expect(persistSource).toContain('const sanitizedAgent = sanitizeAgentNumericFields(agentCustomization);');
	});

	it('全量保存 payload 携带 workpool/provider 并发上限', () => {
		expect(persistSource).toContain('workpoolMaxConcurrency: sanitizedAgent.workpoolMaxConcurrency,');
		expect(persistSource).toContain('providerMaxConcurrency: sanitizedAgent.providerMaxConcurrency,');
	});
});


