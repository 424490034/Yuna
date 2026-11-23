/**
 * lspRequestCoordinator — 编辑器侧 LSP 查询请求的取消协调器。
 *
 * 同一 uri + 位置 + 动作组成一个查询键，每次发起查询分配递增请求 id；
 * 响应返回时只有仍为最新 id 的结果才允许落地，避免早发晚到的旧结果覆盖新结果。
 */

/** 查询请求令牌（键 + 请求 id） */
export interface LspRequestToken {
	/** 查询键（uri + 位置 + 动作） */
	key: string;
	/** 单调递增的请求 id */
	id: number;
}

/** 查询请求协调器 */
export class LspRequestCoordinator {
	/** 请求 id 序列 */
	private sequence = 0;

	/** 各查询键当前最新请求 id */
	private readonly latest = new Map<string, number>();

	/** 发起一次查询并登记为最新（并返回令牌） */
	begin(key: string): LspRequestToken {
		const id = ++this.sequence;
		this.latest.set(key, id);
		return { key, id };
	}

	/** 令牌是否仍为最新（旧请求返回 false，调用方应丢弃响应） */
	isLatest(token: LspRequestToken): boolean {
		return this.latest.get(token.key) === token.id;
	}

	/** 结束请求：仅当仍为最新时移除登记，避免清掉后来者的登记 */
	complete(token: LspRequestToken): void {
		if (this.latest.get(token.key) === token.id) {
			this.latest.delete(token.key);
		}
	}

	/** 清空全部登记（provider 注销 / 窗口销毁时使用） */
	reset(): void {
		this.latest.clear();
	}
}

/** 构造查询键（uri + 动作 + 位置） */
export function lspRequestKey(uri: string, op: string, line: number, character: number): string {
	return `${uri}\u0000${op}\u0000${line}:${character}`;
}
