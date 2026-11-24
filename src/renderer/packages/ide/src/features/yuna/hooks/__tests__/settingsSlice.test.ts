/**
 * settingsSlice.test — 设置切片构建与引用稳定性：
 * 字段全等复用旧引用，无关字段变化不重建切片，字段变化才切换。
 */
import { renderHook } from '@testing-library/react';
import {
	areSettingsSlicesEqual,
	buildSettingsSlice,
	resolveStableSettingsSlice,
	useStableSettingsSlice,
	type SettingsSliceSource,
} from '../settingsSlice';

/** 复用回调引用，便于断言逐字段透传 */
const sharedCallback = jest.fn();

/** 基线数据源：仅填充断言字段，其余字段运行时为 undefined 且保持稳定 */
const baseSource = {
	defaultModel: 'model-a',
	modelEntries: [{ id: 'model-a' }],
	onChangeModelEntries: sharedCallback,
	openSettingsPage: sharedCallback,
} as unknown as SettingsSliceSource;

describe('buildSettingsSlice', () => {
	it('逐字段透传引用并把 openSettingsPage 映射为 openSettingsPageBase', () => {
		const slice = buildSettingsSlice(baseSource);
		expect(slice.defaultModel).toBe('model-a');
		expect(slice.modelEntries).toBe(baseSource.modelEntries);
		expect(slice.onChangeModelEntries).toBe(sharedCallback);
		expect(slice.openSettingsPageBase).toBe(sharedCallback);
	});

	it('不收录设置 hook 之外的外层字段', () => {
		const slice = buildSettingsSlice(baseSource);
		expect('projectAgentSlice' in slice).toBe(false);
		expect('refreshPluginRuntime' in slice).toBe(false);
	});
});

describe('areSettingsSlicesEqual', () => {
	it('字段全等判定为相同', () => {
		const first = buildSettingsSlice(baseSource);
		const second = buildSettingsSlice({ ...baseSource } as unknown as SettingsSliceSource);
		expect(second).not.toBe(first);
		expect(areSettingsSlicesEqual(first, second)).toBe(true);
	});

	it('任一字段引用变化判定为不同', () => {
		const first = buildSettingsSlice(baseSource);
		const changed = buildSettingsSlice({
			...baseSource,
			defaultModel: 'model-b',
		} as unknown as SettingsSliceSource);
		expect(areSettingsSlicesEqual(first, changed)).toBe(false);
	});
});

describe('resolveStableSettingsSlice', () => {
	it('字段全等时复用旧引用', () => {
		const first = buildSettingsSlice(baseSource);
		const rebuilt = buildSettingsSlice({ ...baseSource } as unknown as SettingsSliceSource);
		expect(resolveStableSettingsSlice(first, rebuilt)).toBe(first);
	});

	it('字段变化时返回新切片', () => {
		const first = buildSettingsSlice(baseSource);
		const changed = buildSettingsSlice({
			...baseSource,
			defaultModel: 'model-b',
		} as unknown as SettingsSliceSource);
		const resolved = resolveStableSettingsSlice(first, changed);
		expect(resolved).toBe(changed);
		expect(resolved.defaultModel).toBe('model-b');
	});

	it('无关外层字段变化不影响切片引用（模拟 chrome/workspace/theme 渲染）', () => {
		const first = buildSettingsSlice(baseSource);
		const rebuilt = buildSettingsSlice({
			...baseSource,
			colorMode: 'dark',
			workspace: 'D:/workspace',
		} as unknown as SettingsSliceSource);
		expect(resolveStableSettingsSlice(first, rebuilt)).toBe(first);
	});
});

describe('useStableSettingsSlice', () => {
	it('无关重渲染保持引用，设置字段变化才切换引用', () => {
		const { result, rerender } = renderHook(
			({ source }: { source: SettingsSliceSource }) => useStableSettingsSlice(source),
			{ initialProps: { source: baseSource } },
		);
		const first = result.current;

		rerender({ source: { ...baseSource } as unknown as SettingsSliceSource });
		expect(result.current).toBe(first);

		rerender({
			source: { ...baseSource, defaultModel: 'model-b' } as unknown as SettingsSliceSource,
		});
		expect(result.current).not.toBe(first);
		expect(result.current.defaultModel).toBe('model-b');
	});
});
