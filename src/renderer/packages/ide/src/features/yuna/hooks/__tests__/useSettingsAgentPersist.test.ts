/**
 * @jest-environment node
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// info 即时保存链路埋在大型 hook 内，直接挂载成本过高，按源码锚点校验落盘字段
const settingsSource = readFileSync(join(__dirname, '..', 'useSettings.ts'), 'utf8');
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
		expect(block).toContain('capabilitySourceOverrides: next.capabilitySourceOverrides,');
	});

	it('即时保存 payload 携带手工技能匹配规则', () => {
		const start = indexOfOrThrow("persistDomainDebounced('agent', {");
		const end = indexOfOrThrow('const modelPickerItems');
		const block = settingsSource.slice(start, end);
		expect(block).toContain('manualSkills: next.manualSkills ?? [],');
	});
});

describe('设置全量持久化（agent）', () => {
	it('全量保存 payload 携带手工技能匹配规则', () => {
		expect(persistSource).toContain('manualSkills: agentCustomization.manualSkills ?? [],');
	});
});
