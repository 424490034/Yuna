/**
 * better-sqlite3 内存替身（jest.mock 工厂用）：
 * 按 SQL 特征分发到内存行存储，支持 ideForgeCacheCore 用到的固定语句集。
 * 原生模块按 Electron ABI 编译，系统 Node 下 jest 无法加载，故测试统一走此替身。
 */

/** 单元格值类型 */
type Cell = string | number | null;

/** 内存行 */
type Row = Record<string, Cell>;

/** 替身数据库实例状态 */
interface FakeState {
	/** 实时行（主键序列化） */
	live: Map<string, Row>;
	/** 代次行（主键序列化） */
	generations: Map<string, Row>;
}

/** 实时行主键序列化（分隔符 | 不会出现在键字段的规范形态） */
function liveKeyOf(authKey: string, repo: string, kind: string, number: number, includeComments: number): string {
	return [authKey, repo, kind, number, includeComments].join('|');
}

/** 代次行主键序列化 */
function generationKeyOf(authKey: string, repo: string, kind: string, number: number, fetchedAt: number): string {
	return [authKey, repo, kind, number, fetchedAt].join('|');
}

/** SQL 语句替身：prepare 后按动词+表名分发 */
class FakeStatement {
	/** 宿主库状态 */
	readonly #state: FakeState;

	/** 规范化后的 SQL（分发依据） */
	readonly #sql: string;

	/**
	 * @param state 库内存状态
	 * @param sql 原始 SQL
	 */
	constructor(state: FakeState, sql: string) {
		this.#state = state;
		this.#sql = sql.replace(/\s+/g, ' ').trim();
	}

	/** 单行读取（等值主键查询） */
	get(...params: Cell[]): Row | undefined {
		const sql = this.#sql;
		if (sql.includes('FROM forge_view_cache ')) {
			const [authKey, repo, kind, number, includeComments] = params as [string, string, string, number, number];
			return this.#state.live.get(liveKeyOf(authKey, repo, kind, number, includeComments));
		}
		if (sql.includes('FROM forge_view_cache_generation')) {
			const [authKey, repo, kind, number, fetchedAt] = params as [string, string, string, number, number];
			return this.#state.generations.get(generationKeyOf(authKey, repo, kind, number, fetchedAt));
		}
		return undefined;
	}

	/** 写入/删除（INSERT OR REPLACE / INSERT / UPDATE / DELETE） */
	run(...params: Cell[]): { changes: number } {
		const sql = this.#sql;
		if (sql.startsWith('INSERT OR REPLACE INTO forge_view_cache ')) {
			const [authKey, repo, kind, number, includeComments, fetchedAt, payload, rendered, sourceUrl] = params as [
				string,
				string,
				string,
				number,
				number,
				number,
				string,
				string,
				string | null,
			];
			this.#state.live.set(liveKeyOf(authKey, repo, kind, number, includeComments), {
				auth_key: authKey,
				repo,
				kind,
				number,
				include_comments: includeComments,
				fetched_at: fetchedAt,
				payload,
				rendered,
				source_url: sourceUrl ?? '',
			});
			return { changes: 1 };
		}
		if (sql.startsWith('INSERT INTO forge_view_cache_generation ')) {
			const [authKey, repo, kind, number, fetchedAt, retainedAt, payload, rendered, sourceUrl] = params as [
				string,
				string,
				string,
				number,
				number,
				number,
				string,
				string,
				string | null,
			];
			const key = generationKeyOf(authKey, repo, kind, number, fetchedAt);
			if (this.#state.generations.has(key)) {
				throw new Error('SQLITE_CONSTRAINT_PRIMARYKEY: UNIQUE constraint failed');
			}
			this.#state.generations.set(key, {
				auth_key: authKey,
				repo,
				kind,
				number,
				fetched_at: fetchedAt,
				retained_at: retainedAt,
				payload,
				rendered,
				source_url: sourceUrl ?? '',
			});
			return { changes: 1 };
		}
		if (sql.startsWith('UPDATE forge_view_cache_generation SET retained_at')) {
			const [retainedAt, authKey, repo, kind, number, fetchedAt] = params as [number, string, string, string, number, number];
			const row = this.#state.generations.get(generationKeyOf(authKey, repo, kind, number, fetchedAt));
			if (row) row.retained_at = retainedAt;
			return { changes: row ? 1 : 0 };
		}
		if (
			sql.startsWith(
				'DELETE FROM forge_view_cache_generation WHERE auth_key = ? AND repo = ? AND kind = ? AND number = ? AND fetched_at = ?',
			)
		) {
			const [authKey, repo, kind, number, fetchedAt] = params as [string, string, string, number, number];
			return { changes: this.#state.generations.delete(generationKeyOf(authKey, repo, kind, number, fetchedAt)) ? 1 : 0 };
		}
		if (sql.startsWith('DELETE FROM forge_view_cache_generation WHERE retained_at < ?')) {
			const cutoff = params[0] as number;
			let changes = 0;
			for (const [key, row] of this.#state.generations) {
				if ((row.retained_at as number) < cutoff) {
					this.#state.generations.delete(key);
					changes += 1;
				}
			}
			return { changes };
		}
		if (sql.startsWith('DELETE FROM forge_view_cache_generation')) {
			const changes = this.#state.generations.size;
			this.#state.generations.clear();
			return { changes };
		}
		if (sql.startsWith('DELETE FROM forge_view_cache WHERE repo = ? AND kind IN')) {
			const repo = params[0] as string;
			let changes = 0;
			for (const [key, row] of this.#state.live) {
				if (row.repo === repo && (row.kind === 'pr' || row.kind === 'pr-diff')) {
					this.#state.live.delete(key);
					changes += 1;
				}
			}
			return { changes };
		}
		if (sql.startsWith('DELETE FROM forge_view_cache WHERE repo = ? AND kind = ? AND number = ? AND include_comments = ?')) {
			const [repo, kind, number, includeComments] = params as [string, string, number, number];
			let changes = 0;
			for (const [key, row] of this.#state.live) {
				if (row.repo === repo && row.kind === kind && row.number === number && row.include_comments === includeComments) {
					this.#state.live.delete(key);
					changes += 1;
				}
			}
			return { changes };
		}
		if (sql.startsWith('DELETE FROM forge_view_cache WHERE repo = ? AND kind = ? AND number = ?')) {
			const [repo, kind, number] = params as [string, string, number];
			let changes = 0;
			for (const [key, row] of this.#state.live) {
				if (row.repo === repo && row.kind === kind && row.number === number) {
					this.#state.live.delete(key);
					changes += 1;
				}
			}
			return { changes };
		}
		if (sql.startsWith('DELETE FROM forge_view_cache WHERE repo = ?')) {
			const repo = params[0] as string;
			let changes = 0;
			for (const [key, row] of this.#state.live) {
				if (row.repo === repo) {
					this.#state.live.delete(key);
					changes += 1;
				}
			}
			return { changes };
		}
		if (sql.startsWith('DELETE FROM forge_view_cache WHERE number = ?')) {
			const number = params[0] as number;
			let changes = 0;
			for (const [key, row] of this.#state.live) {
				if (row.number === number) {
					this.#state.live.delete(key);
					changes += 1;
				}
			}
			return { changes };
		}
		if (sql.startsWith('DELETE FROM forge_view_cache WHERE fetched_at < ?')) {
			const cutoff = params[0] as number;
			let changes = 0;
			for (const [key, row] of this.#state.live) {
				if ((row.fetched_at as number) < cutoff) {
					this.#state.live.delete(key);
					changes += 1;
				}
			}
			return { changes };
		}
		if (sql.startsWith('DELETE FROM forge_view_cache')) {
			const changes = this.#state.live.size;
			this.#state.live.clear();
			return { changes };
		}
		return { changes: 0 };
	}
}

/** 替身数据库（仅实现缓存核心用到的 prepare/exec/close） */
export class FakeDatabase {
	/** 库内存状态 */
	readonly #state: FakeState;

	/**
	 * @param _file 库路径（忽略；内存存储）
	 */
	constructor(_file?: string) {
		FakeDatabase.lastInstance = this;
		this.#state = FakeDatabase.sharedState;
	}

	/** 最近创建的实例（断言用） */
	static lastInstance: FakeDatabase | undefined;

	/** 进程级共享状态（跨实例观察行数据） */
	static sharedState: FakeState = { live: new Map(), generations: new Map() };

	/** 最近一次 exec 的 SQL（断言 schema 重建用） */
	static lastExecSql = '';

	/** 清空共享行数据（beforeEach 用） */
	static resetSharedState(): void {
		FakeDatabase.sharedState = { live: new Map(), generations: new Map() };
		FakeDatabase.lastExecSql = '';
	}

	/** 语句准备 */
	prepare(sql: string): FakeStatement {
		return new FakeStatement(this.#state, sql);
	}

	/** 建表/PRAGMA/删表（内存中按语句分发：DROP 清空对应行表） */
	exec(sql: string): void {
		FakeDatabase.lastExecSql = `${FakeDatabase.lastExecSql}\n${sql}`;
		// info 版本重建：DROP 表即清空对应内存行
		if (/DROP TABLE IF EXISTS forge_view_cache_generation/.test(sql)) this.#state.generations.clear();
		if (/DROP TABLE IF EXISTS forge_view_cache\s|DROP TABLE IF EXISTS forge_view_cache;/.test(sql)) this.#state.live.clear();
	}

	/** 关闭（无操作） */
	close(): void {
		// info 内存替身无需关闭
	}
}

/**
 * 构造 jest.mock('better-sqlite3') 工厂返回值（兼容 default import）。
 * @returns 替身模块
 */
export function createFakeBetterSqlite3(): { default: typeof FakeDatabase; __esModule: boolean } {
	return { default: FakeDatabase, __esModule: true };
}
