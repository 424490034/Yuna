/**
 * SettingsAccountPoolCard.model 测试 — 子代理映射键归一（写入与查找共用）。
 */
import {
	buildAccountPoolsSettings,
	buildMappingRows,
	createEmptyPoolRow,
	type MappingRow,
} from '../SettingsAccountPoolCard.model';

/** 构造已填好账户的池行 */
function poolRow(id: string) {
	return { ...createEmptyPoolRow(), id, accounts: ['a1'] };
}

describe('SettingsAccountPoolCard.model 映射归一', () => {
	it('查找按 trim/大小写归一命中，展示保留配置原值', () => {
		const rows = buildMappingRows(['Explore'], { ' explore ': 'high' });
		expect(rows).toHaveLength(1);
		expect(rows[0]).toMatchObject({ name: 'Explore', poolId: 'high' });
	});

	it('名称按归一键去重，避免同义映射被当成两条', () => {
		const rows = buildMappingRows(['Explore', ' explore '], { Explore: 'high' });
		expect(rows).toHaveLength(1);
		expect(rows[0]).toMatchObject({ name: 'Explore', poolId: 'high' });
	});

	it('写入侧拒绝归一后重复的映射', () => {
		const mappingRows: MappingRow[] = [
			{ key: 'm1', name: 'Explore', poolId: 'high' },
			{ key: 'm2', name: ' explore ', poolId: 'high' },
		];
		const result = buildAccountPoolsSettings({
			rows: [poolRow('high')],
			mappingRows,
			defaultPoolId: '',
			knownAccountIds: new Set(['a1']),
		});
		expect(result.ok).toBe(false);
		expect(result.error).toContain('子代理映射重复');
	});

	it('写入侧保留映射原值名称（不强制改写大小写）', () => {
		const result = buildAccountPoolsSettings({
			rows: [poolRow('high')],
			mappingRows: [{ key: 'm1', name: 'Explore', poolId: 'high' }],
			defaultPoolId: '',
			knownAccountIds: new Set(['a1']),
		});
		expect(result.ok).toBe(true);
		expect(result.settings?.subagentPools).toEqual({ Explore: 'high' });
	});
});
