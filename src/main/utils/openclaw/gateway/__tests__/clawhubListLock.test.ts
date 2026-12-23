/**
 * ClawHub listInstalled lock 直读测试：
 * lock.json 存在时直接解析返回（不 spawn CLI）；lock 缺失时回退 CLI runCommand。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ClawHubService } from '../clawhub';

jest.mock('../../../logger', () => ({
	aiLogger: { warn: jest.fn(), info: jest.fn(), error: jest.fn(), debug: jest.fn() },
	dynamicLogCreate: jest.fn(() => ({ warn: jest.fn(), info: jest.fn(), error: jest.fn(), debug: jest.fn() })),
}));

/** 构造带 lock 文件的临时 workDir 实例 */
function makeServiceWithLock(lockBody: unknown): { svc: ClawHubService; dir: string; runCommandSpy: jest.SpyInstance } {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clawhub-lock-'));
	fs.mkdirSync(path.join(dir, '.clawhub'), { recursive: true });
	fs.writeFileSync(path.join(dir, '.clawhub', 'lock.json'), JSON.stringify(lockBody));
	const svc = new ClawHubService();
	(svc as unknown as { workDir: string }).workDir = dir;
	const runCommandSpy = jest.spyOn(svc as unknown as { runCommand: (args: string[]) => Promise<string> }, 'runCommand').mockResolvedValue('');
	return { svc, dir, runCommandSpy };
}

describe('ClawHubService.listInstalled lock 直读', () => {
	afterEach(() => {
		(ClawHubService as unknown as { installedCache: unknown }).installedCache = null;
		jest.restoreAllMocks();
	});

	it('lock.json 存在时直读 skills 映射，不调用 CLI', async () => {
		const { svc, dir, runCommandSpy } = makeServiceWithLock({ skills: { 'hub-skill': { version: '2.3.4' } } });
		const results = await svc.listInstalled();
		expect(runCommandSpy).not.toHaveBeenCalled();
		expect(results).toEqual([
			expect.objectContaining({ slug: 'hub-skill', version: '2.3.4', source: 'openclaw-managed' }),
		]);
		fs.rmSync(dir, { recursive: true, force: true });
	});

	it('lock 缺失时回退 CLI 输出解析', async () => {
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clawhub-nolock-'));
		const svc = new ClawHubService();
		(svc as unknown as { workDir: string }).workDir = dir;
		const spy = jest.spyOn(svc as unknown as { runCommand: (args: string[]) => Promise<string> }, 'runCommand').mockResolvedValue('cli-skill v1.2.3');
		const results = await svc.listInstalled();
		expect(spy).toHaveBeenCalled();
		expect(results[0]?.slug).toBe('cli-skill');
		fs.rmSync(dir, { recursive: true, force: true });
	});

	it('lock 损坏时回退 CLI 且不抛出', async () => {
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clawhub-bad-'));
		fs.mkdirSync(path.join(dir, '.clawhub'), { recursive: true });
		fs.writeFileSync(path.join(dir, '.clawhub', 'lock.json'), '{broken');
		const svc = new ClawHubService();
		(svc as unknown as { workDir: string }).workDir = dir;
		const runCommandSpy = jest.spyOn(svc as unknown as { runCommand: (args: string[]) => Promise<string> }, 'runCommand').mockResolvedValue('');
		await expect(svc.listInstalled()).resolves.toEqual([]);
		expect(runCommandSpy).toHaveBeenCalled();
		fs.rmSync(dir, { recursive: true, force: true });
	});
});
