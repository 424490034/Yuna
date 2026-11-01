/**
 * 改写临时目录管理：mkdtemp 创建、会话共用目录与清理登记。
 *
 * 改写物化与回复槽都落在独立临时根目录：prepare 期按需创建，finalize 期
 * 精确清理；低层查询共用一个会话目录，由 dispose 兜底回收（尽力而为，
 * 清理失败不阻断命令结果）。
 */
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

/** 临时目录管理器构造选项 */
export interface UrlShellTempStoreOptions {
	/**
	 * 临时根目录解析器（缺省取系统临时目录）。
	 * 测试可注入受控目录，使清理断言不受并行进程干扰。
	 */
	resolveRootDir?: () => string;
}

/**
 * 临时目录管理器（每会话一个实例）。
 */
export class UrlShellTempStore {
	/** 已创建且未释放的临时根目录 */
	readonly #created = new Set<string>();
	/** 临时根目录解析器 */
	readonly #resolveRootDir: () => string;
	/** 低层查询共用的会话目录（惰性） */
	#shared: string | null = null;

	/**
	 * @param options 构造选项（缺省系统临时目录）
	 */
	constructor(options?: UrlShellTempStoreOptions) {
		this.#resolveRootDir = options?.resolveRootDir ?? (() => os.tmpdir());
	}

	/**
	 * 创建独立临时根目录并登记（prepare 改写专用）。
	 * @returns 临时根目录绝对路径
	 */
	async create(): Promise<string> {
		const dir = await fs.mkdtemp(path.join(this.#resolveRootDir(), 'yuna-urlfs-'));
		this.#created.add(dir);
		return dir;
	}

	/**
	 * 取会话共用临时根目录（惰性创建；resolveCwd/resolvePath 物化用）。
	 * @returns 会话共用临时根目录
	 */
	async shared(): Promise<string> {
		if (this.#shared === null) this.#shared = await this.create();
		return this.#shared;
	}

	/**
	 * 清理指定临时目录（从登记集合移除；失败不抛）。
	 * @param dir 临时目录；null 直接跳过
	 */
	async cleanup(dir: string | null): Promise<void> {
		if (dir === null) return;
		this.#created.delete(dir);
		await removeDir(dir);
	}

	/**
	 * 清理本管理器登记的全部临时目录（dispose 兜底；幂等）。
	 */
	async dispose(): Promise<void> {
		const pending = [...this.#created];
		this.#created.clear();
		await Promise.all(pending.map((dir) => removeDir(dir)));
	}
}

/**
 * 递归删除目录（尽力而为，失败静默）。
 * @param dir 目标目录
 */
async function removeDir(dir: string): Promise<void> {
	await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined);
}
