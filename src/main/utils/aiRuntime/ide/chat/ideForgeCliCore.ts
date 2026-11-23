/**
 * forge CLI 抽象核心（gh/glab 共用，纯进程层，不依赖 Electron）。
 *
 * 设计：
 * - 小输出走 execFile（一次性字符串返回），保持既有调用面；
 * - 大输出（PR/MR diff）走 streamToFile：stdout 直接落临时文件，
 *   超过字节上限立即终止子进程并报告 truncated，由调用方降级文件级摘要；
 * - 失败信息统一带 CLI 名与 stderr 摘要。
 */
import { execFile, execFileSync, spawn } from 'node:child_process';
import { createWriteStream } from 'node:fs';

/** CLI 超时（毫秒） */
export const FORGE_CLI_TIMEOUT_MS = 30_000;

/** CLI 一次性输出截断上限（字节） */
export const FORGE_CLI_MAX_BYTES = 8 * 1024 * 1024;

/** 流式落盘选项 */
export interface ForgeCliStreamOptions {
	/** 工作目录 */
	cwd?: string;
	/** 中止信号 */
	signal?: AbortSignal;
	/** 输出文件路径（调用方创建并负责清理） */
	filePath: string;
	/** 字节上限（超过即终止并报告 truncated） */
	maxBytes: number;
}

/** 流式落盘结果 */
export interface ForgeCliStreamResult {
	/** 实际写入字节数（含超限后未写入的尾部不计） */
	bytes: number;
	/** 是否因超过字节上限被截断 */
	truncated: boolean;
}

/** forge CLI 抽象（gh/glab 共用；测试注入替身） */
export interface ForgeCli {
	/** PATH 可用性（缓存探测） */
	available(): boolean;
	/** 执行子命令返回 stdout；失败抛出含 stderr 摘要的错误 */
	run(args: readonly string[], options?: { cwd?: string; signal?: AbortSignal }): Promise<string>;
	/** 可选：流式把 stdout 落盘（超过上限截断并终止进程） */
	streamToFile?(args: readonly string[], options: ForgeCliStreamOptions): Promise<ForgeCliStreamResult>;
}

/**
 * 创建 execFile 形态 CLI（gh/glab 共用工厂）。
 * @param bin 可执行文件名
 * @returns CLI 抽象
 */
export function createExecFileCli(bin: string): ForgeCli {
	/** 可用性缓存（探测一次；安装变更需重启会话） */
	let probe: boolean | undefined;
	return {
		available(): boolean {
			if (probe !== undefined) return probe;
			try {
				execFileSync(process.platform === 'win32' ? 'where' : 'which', [bin], { stdio: 'ignore' });
				probe = true;
			} catch {
				probe = false;
			}
			return probe;
		},
		async run(args, options): Promise<string> {
			return await new Promise((resolve, reject) => {
				execFile(
					bin,
					[...args],
					{
						timeout: FORGE_CLI_TIMEOUT_MS,
						windowsHide: true,
						maxBuffer: FORGE_CLI_MAX_BYTES,
						...(options?.cwd ? { cwd: options.cwd } : {}),
						...(options?.signal ? { signal: options.signal } : {}),
					},
					(error, stdout, stderr) => {
						if (error) {
							const detail = String(stderr || stdout || error.message).trim().slice(0, 400);
							reject(new Error(`${bin} failed: ${detail || error.message}`));
							return;
						}
						resolve(String(stdout ?? ''));
					},
				);
			});
		},
		async streamToFile(args, options): Promise<ForgeCliStreamResult> {
			return await new Promise<ForgeCliStreamResult>((resolve, reject) => {
				const child = spawn(bin, [...args], {
					windowsHide: true,
					...(options.cwd ? { cwd: options.cwd } : {}),
					...(options.signal ? { signal: options.signal } : {}),
				});
				const sink = createWriteStream(options.filePath, { mode: 0o600 });
				let bytes = 0;
				let truncated = false;
				let settled = false;
				let stderr = '';
				/** 结算失败（清理子进程/文件流/定时器） */
				const fail = (error: Error): void => {
					if (settled) return;
					settled = true;
					if (timer) clearTimeout(timer);
					sink.destroy();
					child.kill();
					reject(error);
				};
				/** 结算成功（等待文件流落盘） */
				const succeed = (result: ForgeCliStreamResult): void => {
					if (settled) return;
					settled = true;
					if (timer) clearTimeout(timer);
					if (result.truncated) {
						sink.destroy();
						resolve(result);
						return;
					}
					sink.end(() => resolve(result));
				};
				const timer = setTimeout(() => {
					child.kill();
					fail(new Error(`${bin} failed: timed out after ${FORGE_CLI_TIMEOUT_MS}ms`));
				}, FORGE_CLI_TIMEOUT_MS);
				child.stdout.on('data', (chunk: Buffer) => {
					if (truncated || settled) return;
					bytes += chunk.length;
					// info 超限立刻停止读取并杀子进程：后续输出一律丢弃，绝不进内存
					if (bytes > options.maxBytes) {
						truncated = true;
						child.kill();
						sink.destroy();
						succeed({ bytes: options.maxBytes, truncated: true });
						return;
					}
					if (!sink.write(chunk)) {
						child.stdout.pause();
						sink.once('drain', () => child.stdout.resume());
					}
				});
				child.stderr.on('data', (chunk: Buffer) => {
					if (stderr.length < 400) stderr += chunk.toString('utf8');
				});
				sink.once('error', (error) => fail(error instanceof Error ? error : new Error(String(error))));
				child.once('error', (error) => fail(error instanceof Error ? error : new Error(String(error))));
				child.once('close', (code) => {
					if (truncated || settled) return;
					if (code !== 0) {
						const detail = stderr.trim().slice(0, 400);
						fail(new Error(`${bin} failed: ${detail || `exit code ${code}`}`));
						return;
					}
					succeed({ bytes, truncated: false });
				});
			});
		},
	};
}

/** gh CLI 实例（issue:// 与 pr:// 数据源） */
export const ghCli: ForgeCli = createExecFileCli('gh');
