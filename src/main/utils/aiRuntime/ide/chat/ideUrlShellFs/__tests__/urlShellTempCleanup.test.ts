/**
 * @jest-environment node
 */
// info 临时目录清理回归锁：改写中途失败与轮次取消后临时目录必须清理干净
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import { createUrlShellFixture, type UrlShellFixture } from './helpers/urlShellFixture';
import { expectUrlFsCode } from './helpers/urlShellAssert';

/** 受控临时根结果 */
interface ControlledTempRoot {
	/** 受控临时根绝对路径 */
	controlled: string;
	/** 删除受控临时根 */
	cleanup(): Promise<void>;
}

/**
 * 创建受控临时根（会话 tempRootDir 注入；清理断言隔离并行测试干扰）。
 * @returns 受控目录与清理函数
 */
async function createControlledTempRoot(): Promise<ControlledTempRoot> {
	const controlled = await fs.mkdtemp(path.join(os.tmpdir(), 'urlshell-cleanup-tmp-'));
	return {
		controlled,
		async cleanup() {
			await fs.rm(controlled, { recursive: true, force: true });
		},
	};
}

/**
 * 统计受控临时根下的 yuna-urlfs-* 条目（清理断言数据源）。
 * @param controlled 受控临时根
 * @returns yuna-urlfs-* 条目名列表
 */
async function listSessionTempEntries(controlled: string): Promise<string[]> {
	const entries = await fs.readdir(controlled).catch(() => [] as string[]);
	return entries.filter((name) => name.startsWith('yuna-urlfs-'));
}

describe('命令通道 URL 文件系统：临时目录清理回归', () => {
	let fixture: UrlShellFixture;

	beforeEach(async () => {
		fixture = await createUrlShellFixture();
	});

	afterEach(async () => {
		await fixture.dispose();
	});

	it('改写中途失败：已创建的临时目录随 dispose 清理（无泄漏）', async () => {
		const { controlled, cleanup } = await createControlledTempRoot();
		try {
			const session = fixture.makeSession({ tempRootDir: controlled });
			// info cd glob 多命中：物化临时文件后抛 EINVAL（改写中途失败）
			await expectUrlFsCode(session.prepareCommand('cd vmd://guide/*.md'), 'EINVAL');
			expect(await listSessionTempEntries(controlled)).toHaveLength(1);
			await session.dispose();
			expect(await listSessionTempEntries(controlled)).toHaveLength(0);
		} finally {
			await cleanup();
		}
	});

	it('轮次取消：finalize 清理改写临时目录，dispose 清理共用目录', async () => {
		const { controlled, cleanup } = await createControlledTempRoot();
		try {
			const session = fixture.makeSession({ tempRootDir: controlled });
			const prepared = await session.prepareCommand('echo bye > out://');
			expect(prepared.tempDir).not.toBeNull();
			await fs.writeFile(prepared.replySinks[0].tempPath, 'bye\n', 'utf8');
			const finalized = await session.finalize(prepared, { cancelled: true });
			expect(finalized.replies).toEqual([]);
			// info 改写临时目录随 finalize 精确清理
			await expect(fs.stat(prepared.tempDir as string)).rejects.toThrow();
			// info 共用查询目录随 dispose 兜底清理
			await session.dispose();
			expect(await listSessionTempEntries(controlled)).toHaveLength(0);
		} finally {
			await cleanup();
		}
	});

	it('中止信号 + 成功 finalize：临时目录同样清理', async () => {
		const { controlled, cleanup } = await createControlledTempRoot();
		try {
			const controller = new AbortController();
			const session = fixture.makeSession({
				context: { ...fixture.baseContext, signal: controller.signal },
				tempRootDir: controlled,
			});
			const prepared = await session.prepareCommand('cat vmd://guide/step1.md');
			expect(prepared.tempDir).not.toBeNull();
			// info 查询面物化走会话共用目录（与改写目录并存）
			await session.resolvePath('vmd://guide/step2.md');
			controller.abort();
			const finalized = await session.finalize(prepared, { cancelled: true });
			expect(finalized.replies).toEqual([]);
			await expect(fs.stat(prepared.tempDir as string)).rejects.toThrow();
			await session.dispose();
			expect(await listSessionTempEntries(controlled)).toHaveLength(0);
		} finally {
			await cleanup();
		}
	});
});
