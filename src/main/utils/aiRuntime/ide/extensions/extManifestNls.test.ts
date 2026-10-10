/**
 * @jest-environment node
 */
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
	readExtensionNlsTable,
	resolveExtensionNlsString,
	resolveExtensionNlsValue,
	resetExtensionNlsCacheForTest,
} from './extManifestNls';

describe('extManifestNls — 扩展清单 %key% 占位符解析', () => {
	let workDir = '';

	beforeEach(async () => {
		workDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ext-nls-'));
		resetExtensionNlsCacheForTest();
	});

	afterEach(async () => {
		await fsp.rm(workDir, { recursive: true, force: true });
	});

	/** 写入扩展目录的 package.nls.json */
	async function writeNls(table: Record<string, string>): Promise<void> {
		await fsp.writeFile(path.join(workDir, 'package.nls.json'), JSON.stringify(table), 'utf8');
	}

	it('非占位符字符串原样返回（不读 nls 表）', async () => {
		await expect(resolveExtensionNlsString(workDir, '普通文案')).resolves.toBe('普通文案');
		await expect(resolveExtensionNlsString(workDir, '')).resolves.toBe('');
	});

	it('%key% 按扩展目录 package.nls.json 解析', async () => {
		await writeNls({ 'ext.title': '演示配置' });
		await expect(resolveExtensionNlsString(workDir, '%ext.title%')).resolves.toBe('演示配置');
	});

	it('nls 表缺失时保留原占位符', async () => {
		await expect(resolveExtensionNlsString(workDir, '%ext.missing%')).resolves.toBe('%ext.missing%');
	});

	it('键在 nls 表缺失时保留原占位符', async () => {
		await writeNls({ other: '别的' });
		await expect(resolveExtensionNlsString(workDir, '%ext.missing%')).resolves.toBe('%ext.missing%');
	});

	it('nls 表损坏（非法 JSON）时保留原占位符且不抛错', async () => {
		await fsp.writeFile(path.join(workDir, 'package.nls.json'), '{oops', 'utf8');
		await expect(resolveExtensionNlsString(workDir, '%ext.k%')).resolves.toBe('%ext.k%');
	});

	it('nls 值非字符串的键保留原占位符', async () => {
		await writeNls({ 'ext.num': 42 } as unknown as Record<string, string>);
		await expect(resolveExtensionNlsString(workDir, '%ext.num%')).resolves.toBe('%ext.num%');
	});

	it('解析结果按目录缓存（第二次读取命中缓存）', async () => {
		await writeNls({ 'ext.k': '首次' });
		await expect(resolveExtensionNlsString(workDir, '%ext.k%')).resolves.toBe('首次');
		// info 缓存后即使磁盘文件变化也不再读取（扩展版本目录运行期不可变）
		await writeNls({ 'ext.k': '改过' });
		await expect(resolveExtensionNlsString(workDir, '%ext.k%')).resolves.toBe('首次');
	});

	it('readExtensionNlsTable 缺失时返回 null，供调用方判空', async () => {
		await expect(readExtensionNlsTable(workDir)).resolves.toBeNull();
	});

	it('深度遍历：对象/数组内的占位符全部解析，键名不参与替换', async () => {
		await writeNls({ 'a.b': '甲', 'a.c': '乙' });
		const input = {
			description: '%a.b%',
			list: ['%a.c%', 'plain'],
			nested: { deep: { markdownDescription: '%a.b%' } },
			'%a.b%': '键名不替换',
			count: 3,
			enabled: true,
		};
		const result = (await resolveExtensionNlsValue(workDir, input)) as typeof input;
		expect(result.description).toBe('甲');
		expect(result.list).toEqual(['乙', 'plain']);
		expect(result.nested.deep.markdownDescription).toBe('甲');
		expect(result['%a.b%']).toBe('键名不替换');
		expect(result.count).toBe(3);
		expect(result.enabled).toBe(true);
	});

	it('超深嵌套超出深度上限时原样保留（防循环引用）', async () => {
		await writeNls({ 'a.k': '值' });
		let deep: unknown = '%a.k%';
		for (let i = 0; i < 12; i += 1) {
			deep = { child: deep };
		}
		const result = await resolveExtensionNlsValue(workDir, deep);
		// info 深度封顶 8 层：超出部分不再下钻，占位符原样保留（不抛错、不死循环）
		expect(JSON.stringify(result)).toContain('%a.k%');
	});
});
