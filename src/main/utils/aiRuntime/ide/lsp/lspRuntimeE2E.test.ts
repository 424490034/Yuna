/**
 * @jest-environment node
 */
// info 联网端到端验证：默认整体跳过，仅当 YUNA_LSP_E2E=1 时执行（会真实下载约 100MB，不进 CI）
import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createMessageConnection, StreamMessageReader, StreamMessageWriter } from 'vscode-jsonrpc/node';
import type { MessageConnection } from 'vscode-jsonrpc/node';
import { collectLanguageIntentSignals } from './languageIntentProbe';
import { extractTarGz, extractZip } from './lspArchive';
import { downloadFile, fetchChecksum, verifyChecksum } from './lspDownload';
import { buildJdtLaunchSpec, findLauncherJar, jdtConfigDirName } from './lspJavaCommand';
import { jreDownloadUrl, resolveJavaExecutable } from './managedJre';
import { buildScopedConfig } from './lspServerCommands';
import { getRegistryEntry } from './lspServerRegistry';

/** 是否启用联网验证 */
const ENABLED = process.env.YUNA_LSP_E2E === '1';
/** 启用时执行、否则整体跳过 */
const maybe = ENABLED ? describe : describe.skip;

// info 必须在模块作用域设置：放在 beforeAll 里不生效（用例超时在排队时即已确定）
// info 上游镜像实测极慢（download.eclipse.org 约 30KB/s，JDT LS 51MB 需约 30 分钟），
// info 故整体放宽到 60 分钟，避免把「上游慢」误报成「实现失败」
jest.setTimeout(3_600_000);

// info 下载缓存目录：上游极慢（download.eclipse.org 约 30KB/s，JDT LS 51MB 需约 30 分钟），
// info 若每次运行都重下会导致「启动参数调一次 = 等半小时」；归档按文件名缓存并跨运行复用。
const CACHE_DIR = path.join(process.cwd(), 'node_modules', '.cache', 'lsp-e2e-cache');

/** 临时工作目录 */
let workDir = '';

/** 带缓存的下载：命中非空归档直接复用，未命中则下载到 `.part` 后原子改名 */
async function downloadCached(url: string, fileName: string): Promise<string> {
	await fsp.mkdir(CACHE_DIR, { recursive: true });
	const cached = path.join(CACHE_DIR, fileName);
	const stat = await fsp.stat(cached).catch(() => null);
	if (stat && stat.size > 0) {
		// eslint-disable-next-line no-console
		console.log(`[e2e] 复用缓存 ${fileName}（${stat.size} 字节）`);
		return cached;
	}
	const partial = `${cached}.part`;
	await downloadFile(url, partial);
	await fsp.rename(partial, cached);
	return cached;
}

beforeAll(async () => {
	workDir = await fsp.mkdtemp(path.join(process.cwd(), 'node_modules', '.cache', 'lsp-e2e-'));
});

afterAll(async () => {
	if (workDir) {
		await fsp.rm(workDir, { recursive: true, force: true });
	}
});

/** 已启动的会话句柄 */
interface RunningServer {
	/** JSON-RPC 连接 */
	connection: MessageConnection;
	/** 子进程 */
	child: ChildProcess;
	/** initialize 响应 */
	initialize: { capabilities?: Record<string, unknown> };
	/** 累积的 stderr */
	stderrText: () => string;
	/** 优雅关闭 */
	stop: () => Promise<void>;
}

/** 启动语言服务器并完成 initialize 握手 */
async function startServer(command: string, args: string[], rootDir: string): Promise<RunningServer> {
	const child = spawn(command, args, { stdio: ['pipe', 'pipe', 'pipe'] });
	let stderrText = '';
	child.stderr?.on('data', (chunk) => {
		stderrText += String(chunk);
	});
	const connection = createMessageConnection(
		new StreamMessageReader(child.stdout!),
		new StreamMessageWriter(child.stdin!)
	);
	connection.listen();
	const initialize = (await connection.sendRequest('initialize', {
		processId: process.pid,
		rootUri: pathToFileURL(rootDir).toString(),
		rootPath: rootDir,
		capabilities: {
			workspace: {},
			textDocument: {
				synchronization: {},
				publishDiagnostics: {},
				completion: { completionItem: { snippetSupport: false } },
				hover: { contentFormat: ['markdown', 'plaintext'] },
				definition: { linkSupport: true },
			},
		},
		clientInfo: { name: 'yuna-e2e' },
	})) as { capabilities?: Record<string, unknown> };
	await connection.sendNotification('initialized', {});
	return {
		connection,
		child,
		initialize,
		stderrText: () => stderrText,
		stop: async () => {
			const exited = new Promise<void>((resolve) => {
				if (child.exitCode !== null || child.signalCode !== null) {
					resolve();
					return;
				}
				child.once('exit', () => resolve());
			});
			try {
				await connection.sendRequest('shutdown');
				await connection.sendNotification('exit');
			} catch {
				// info 服务端可能已退出，忽略
			}
			connection.dispose();
			child.kill();
			// info 必须等子进程真正退出再让 afterAll 清理临时目录，否则会 EBUSY（文件仍被占用）
			await Promise.race([exited, new Promise<void>((resolve) => setTimeout(resolve, 10_000))]);
		},
	};
}

/** 在源码中定位锚点，返回 LSP 约定行列（0 起始；innerOffset 为锚点内偏移） */
function positionOf(source: string, needle: string, innerOffset = 0): { line: number; character: number } {
	const lines = source.split('\n');
	for (let index = 0; index < lines.length; index += 1) {
		const column = lines[index]!.indexOf(needle);
		if (column >= 0) {
			return { line: index, character: column + innerOffset };
		}
	}
	throw new Error(`未找到锚点：${needle}`);
}

/** 打开文档（真实语言服务器要求先 didOpen 才能分析） */
async function openDocument(server: RunningServer, filePath: string, languageId: string, text: string): Promise<void> {
	await server.connection.sendNotification('textDocument/didOpen', {
		textDocument: { uri: pathToFileURL(filePath).toString(), languageId, version: 1, text },
	});
}

maybe('语言服务器联网端到端验证', () => {
	it('注册表全部下载地址可访问（HEAD）', async () => {
		const entries = ['python', 'typescript', 'java'] as const;
		for (const id of entries) {
			const entry = getRegistryEntry(id)!;
			const url = entry.downloads.default!;
			const response = await fetch(url, { method: 'HEAD', redirect: 'follow' });
			expect({ id, status: response.status, ok: response.ok }).toMatchObject({ ok: true });
			if (entry.checksumUrl) {
				const checksum = await fetchChecksum(entry.checksumUrl);
				expect({ id, checksum }).toMatchObject({ checksum: expect.any(String) });
			}
		}
	});

	it('记录本机意图信号（仅用于下载提示，不作能力门禁）', () => {
		const signals = collectLanguageIntentSignals();
		// eslint-disable-next-line no-console
		console.log('[e2e] 意图信号', JSON.stringify(signals));
		expect(signals.map((item) => item.id)).toEqual(expect.arrayContaining(['python', 'java']));
	});

	it('Python：下载 → 解包 → 启动 → initialize → 补全', async () => {
		const entry = getRegistryEntry('python')!;
		const installDir = path.join(workDir, 'python');
		const archive = await downloadCached(entry.downloads.default!, 'basedpyright.tgz');
		await extractTarGz(archive, installDir, entry.stripRoot);
		const spec = buildScopedConfig({ entry, installDir, execPath: process.execPath });
		expect(spec).not.toBeNull();
		const scriptPath = spec?.args?.[0] ?? '';
		expect(scriptPath).not.toBe('');
		expect(fs.existsSync(scriptPath)).toBe(true);

		const rootDir = path.join(workDir, 'ws-python');
		await fsp.mkdir(rootDir, { recursive: true });
		const source = 'value = 42\nvalue.\n';
		const file = path.join(rootDir, 'demo.py');
		await fsp.writeFile(file, source, 'utf-8');
		const server = await startServer(spec!.command, spec?.args ?? [], rootDir);
		try {
			expect(server.initialize.capabilities?.completionProvider).toBeDefined();
			await openDocument(server, file, 'python', source);
			const result = (await server.connection.sendRequest('textDocument/completion', {
				textDocument: { uri: pathToFileURL(file).toString() },
				position: positionOf(source, 'value.', 'value.'.length),
			})) as { items?: Array<{ label: string }> } | Array<{ label: string }> | null;
			const labels = (Array.isArray(result) ? result : result?.items ?? []).map((item) => item.label);
			expect(labels).toContain('bit_length');
		} finally {
			await server.stop();
		}
	});

	it('Java：托管 JRE + JDT LS → initialize → 补全与跳转（不依赖系统 JDK）', async () => {
		const entry = getRegistryEntry('java')!;
		// 1) 托管 JRE（Adoptium 官方 API）
		const jreDir = path.join(workDir, 'jre');
		const jreArchive = await downloadCached(jreDownloadUrl(process.platform, process.arch), 'jre-archive');
		await extractZip(jreArchive, jreDir, true);
		// info 直接用生产解析函数断言（避免在测试里重复一遍平台三元表达式）
		const javaPath = resolveJavaExecutable(jreDir);
		expect(javaPath).toEqual(expect.any(String));

		// 2) JDT LS 本体 + 官方 .sha256 校验
		const installDir = path.join(workDir, 'jdtls');
		const archive = await downloadCached(entry.downloads.default!, 'jdt-language-server.tar.gz');
		const expected = await fetchChecksum(entry.checksumUrl!);
		expect(expected).toEqual(expect.any(String));
		await verifyChecksum(archive, expected!);
		await extractTarGz(archive, installDir, entry.stripRoot);
		const launcherJar = await findLauncherJar(installDir, entry.launcherGlob!);
		expect(launcherJar).toEqual(expect.any(String));

		// 3) 启动参数由托管 JRE 组装（不读系统 PATH）
		const spec = buildJdtLaunchSpec({
			javaExecutable: javaPath!,
			launcherJar: launcherJar!,
			// info 同 javaPath：configuration 目录名也走生产函数
			configurationDir: path.join(installDir, jdtConfigDirName()),
			dataDir: path.join(workDir, 'jdt-data'),
		});
		expect(spec.command).toBe(javaPath);

		const rootDir = path.join(workDir, 'ws-java');
		await fsp.mkdir(rootDir, { recursive: true });
		const source = [
			'class Helper {',
			'    int value() { return 1; }',
			'}',
			'class Main {',
			'    void run() {',
			'        Helper h = new Helper();',
			'        String s = "abc";',
			'        h.value();',
			'        s.',
			'    }',
			'}',
			'',
		].join('\n');
		const file = path.join(rootDir, 'Main.java');
		await fsp.writeFile(file, source, 'utf-8');
		const server = await startServer(spec.command, spec.args, rootDir);
		try {
			expect(server.initialize.capabilities?.completionProvider).toBeDefined();
			await openDocument(server, file, 'java', source);
			const uri = pathToFileURL(file).toString();
			const completion = (await server.connection.sendRequest('textDocument/completion', {
				textDocument: { uri },
				position: positionOf(source, 's.', 's.'.length),
			})) as { items?: Array<{ label: string }> } | Array<{ label: string }> | null;
			const labels = (Array.isArray(completion) ? completion : completion?.items ?? []).map((item) => item.label);
			// info 诊断落盘：核对 JDT LS 补全标签的实际格式、数量与是否还有后续（jest 输出会截断长数组）
			const completionList = Array.isArray(completion)
				? null
				: (completion as { isIncomplete?: boolean } | null);
			await fsp.writeFile(
				path.join(CACHE_DIR, 'java-completion-labels.json'),
				JSON.stringify({ isIncomplete: completionList?.isIncomplete ?? null, count: labels.length, labels }, null, 2),
				'utf-8'
			);
			// info JDT LS 的补全标签带签名（形如 `charAt(int arg0) : char`），且单次返回有数量上限
			// info （实测 50 项、按名称排序，`substring` 会落在窗口之外），故断言「命中任一 String 方法」
			// info 而非指定方法名——避免把「列表上限」误判成「能力缺失」
			const stringMethodPattern = /^(charAt|length|indexOf|concat|replaceAll|substring|toUpperCase)\(/;
			expect(labels.some((label) => stringMethodPattern.test(label))).toBe(true);

			const definitions = (await server.connection.sendRequest('textDocument/definition', {
				textDocument: { uri },
				position: positionOf(source, 'h.value()', 'h.'.length),
			})) as Array<{ range: { start: { line: number } } }> | { range: { start: { line: number } } } | null;
			const first = Array.isArray(definitions) ? definitions[0] : definitions;
			// info 定义应落在 Helper.value()（源码第 2 行，0 起始索引 1）
			expect(first?.range.start.line).toBe(1);
		} catch (error) {
			// eslint-disable-next-line no-console
			console.log('[e2e] JDT LS stderr:', server.stderrText().slice(-4000));
			throw error;
		} finally {
			await server.stop();
		}
	});
});
