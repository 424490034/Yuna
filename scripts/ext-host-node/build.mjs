// 扩展宿主（Node 进程）构建脚本
//
// 目标：把 VS Code 的 Node 扩展宿主编译成单文件 bundle，供 utilityProcess 子进程加载，
// 使 Node 依赖型扩展（有 main 入口、用 fs/child_process/原生 require）能够真正运行。
//
// 关键设计：
// - 宿主代码取 VS Code 官方源码（commit 与 workbench 侧 @codingame 使用的版本严格一致），
//   避免 RPC typeId 不一致；不引入任何专有产物（源码为 MIT）。
// - 用 esbuild 一次性编译（TS + 装饰器），无需另建构建流水线。
// - 可选原生依赖保持 external（源码以 `await import()` 懒加载并用 try/catch 兜底）。
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..', '..');

/** 与 workbench 侧 @codingame/monaco-vscode-api 内嵌的 VS Code 版本严格一致 */
const VSCODE_COMMIT = '7debcd0e2acdea1c52de81bf9ee1620444407dda';
/** 该 commit 对应的 VS Code 版本（仅用于日志与缓存命名） */
const VSCODE_VERSION = '1.138.0';
/** @vscode/proxy-agent 版本：与上述 VS Code 版本声明的范围一致 */
const PROXY_AGENT_VERSION = '0.45';
/** vscode-regexpp 版本：宿主内静态导入，必须打进 bundle */
const REGEXPP_VERSION = '3.1.0';

const CACHE = path.join(ROOT, 'node_modules', '.cache');
const SRC_ARCHIVE = path.join(CACHE, `vscode-${VSCODE_VERSION}.tar.gz`);
const SRC_DIR = path.join(CACHE, `vscode-${VSCODE_VERSION}`, `vscode-${VSCODE_COMMIT}`, 'src', 'vs');
const VENDOR = path.join(ROOT, 'vendor', 'ext-host-node');
const OUT_DIR = path.join(ROOT, 'dist-electron', 'ext-host-node');
const OUT_FILE = path.join(OUT_DIR, 'extHostNodeMain.mjs');

/** 日志 */
function log(msg) {
	console.log(`[ext-host-node] ${msg}`);
}

/** 下载 URL 到文件（Node 内置 fetch，避免依赖 curl） */
async function download(url, dest) {
	log(`下载 ${url}`);
	const res = await fetch(url, { redirect: 'follow' });
	if (!res.ok || !res.body) {
		throw new Error(`下载失败：HTTP ${res.status} ${url}`);
	}
	await fs.promises.mkdir(path.dirname(dest), { recursive: true });
	await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(dest));
}

/** 确保 VS Code 源码已就绪（缓存 tarball + 解压出 src/vs） */
async function ensureSource() {
	const requiredFiles = [
		'workbench/api/node/extensionHostProcess.ts',
		'base/common/json.ts',
		'editor/common/core/range.ts',
	];
	if (
		requiredFiles.every((file) => fs.existsSync(path.join(SRC_DIR, file)))
	) {
		return;
	}
	if (!fs.existsSync(SRC_ARCHIVE)) {
		await download(`https://codeload.github.com/microsoft/vscode/tar.gz/${VSCODE_COMMIT}`, SRC_ARCHIVE);
	}
	log(`解压源码到 ${path.relative(ROOT, SRC_DIR)}`);
	const extractRoot = path.dirname(path.dirname(path.dirname(SRC_DIR)));
	fs.mkdirSync(extractRoot, { recursive: true });
	execFileSync(
		'tar',
		['-xzf', SRC_ARCHIVE, '-C', extractRoot, `vscode-${VSCODE_COMMIT}/src/vs`],
		{ stdio: 'inherit' }
	);
	if (!fs.existsSync(path.join(SRC_DIR, 'workbench', 'api', 'node', 'extensionHostProcess.ts'))) {
		throw new Error('源码解压后仍缺少扩展宿主入口');
	}
}

/** 确保 vendored 依赖已就绪（vscode-regexpp 静态导入需打进 bundle） */
async function ensureVendorDeps() {
	const regexppPkg = path.join(VENDOR, 'vscode-regexpp', 'package.json');
	if (!fs.existsSync(regexppPkg)) {
		const tgz = path.join(CACHE, `vscode-regexpp-${REGEXPP_VERSION}.tgz`);
		if (!fs.existsSync(tgz)) {
			await download(
				`https://registry.npmjs.org/vscode-regexpp/-/vscode-regexpp-${REGEXPP_VERSION}.tgz`,
				tgz
			);
		}
		log('解压 vscode-regexpp');
		fs.mkdirSync(path.join(VENDOR, 'vscode-regexpp'), { recursive: true });
		execFileSync(
			'tar',
			['-xzf', tgz, '-C', path.join(VENDOR, 'vscode-regexpp'), '--strip-components=1'],
			{ stdio: 'inherit' }
		);
	}
	// @vscode/proxy-agent 是扩展宿主启动路径的静态依赖，装在 vendor 隔离目录（不污染项目依赖）
	const proxyPkg = path.join(VENDOR, 'node_modules', '@vscode', 'proxy-agent', 'package.json');
	if (!fs.existsSync(proxyPkg)) {
		log('安装 @vscode/proxy-agent 到 vendor（隔离目录）');
		// info Windows 下 npm 是 npm.cmd：Node 18.20.2/20.12.2/22+ 起禁止不带 shell 直接 spawn
		// info .cmd/.bat（CVE-2024-27980 修复），否则抛 EINVAL，故必须经 shell 启动；
		// info 以整串命令 + 显式引号传入，规避「参数仅拼接不转义」的告警，并兼容含空格的安装路径。
		const npmInstallCmd = [
			'npm install',
			`--prefix "${VENDOR}"`,
			'--no-save',
			'--ignore-scripts',
			'--no-audit',
			'--no-fund',
			`"@vscode/proxy-agent@${PROXY_AGENT_VERSION}"`,
		].join(' ');
		execFileSync(npmInstallCmd, {
			stdio: 'inherit',
			cwd: ROOT,
			shell: true,
		});
	}
}

/** 编译宿主 bundle */
async function build() {
	fs.mkdirSync(OUT_DIR, { recursive: true });
	const entry = path.join(SRC_DIR, 'workbench', 'api', 'node', 'extensionHostProcess.ts');
	log(`编译 ${path.relative(ROOT, entry)}`);
	const result = await esbuild.build({
		entryPoints: [entry],
		bundle: true,
		platform: 'node',
		// info ESM 输出：保持源码 `await import(...)` 的动态语义（可选原生依赖懒加载，
		// info 缺失时由源码 try/catch 兜住）；CJS 输出会把它们转成顶层 require 直接崩
		format: 'esm',
		target: 'node20',
		outfile: OUT_FILE,
		absWorkingDir: ROOT,
		// info 可选原生依赖：源码以 await import + try/catch 使用，保持 external
		external: [
			'electron',
			'@vscode/native-watchdog',
			'@vscode/ripgrep',
			'@vscode/ripgrep-universal',
			'@vscode/windows-registry',
			'@vscode/windows-ca-certs',
			'@vscode/windows-process-tree',
			'@vscode/deviceid',
			'@vscode/spdlog',
			'@vscode/policy-watcher',
			'@vscode/sudo-prompt',
			'@parcel/watcher',
			'native-keymap',
			'kerberos',
		],
		// info 扩展解析路径：vendored 依赖
		nodePaths: [path.join(VENDOR, 'node_modules')],
		alias: {
			'vscode-regexpp': path.join(VENDOR, 'vscode-regexpp'),
		},
		// info 源码 TS 配置：装饰器 + legacy 类字段语义（VS Code 依赖）
		tsconfigRaw: {
			compilerOptions: {
				experimentalDecorators: true,
				useDefineForClassFields: false,
				target: 'es2022',
				module: 'esnext',
				moduleResolution: 'bundler',
			},
		},
		// info 非代码资源在 Node 宿主里无意义
		loader: { '.css': 'empty', '.ttf': 'empty', '.node': 'file' },
		// info ESM 输出下打包的 CJS 依赖内部 require 需要真实 require（esbuild 的 __require shim 复用作用域内已有 require）
		banner: {
			js: "import { createRequire as __esbuildCreateRequire } from 'node:module';\nvar require = __esbuildCreateRequire(import.meta.url);",
		},
		logLevel: 'warning',
		metafile: true,
	});
	const outputs = Object.entries(result.metafile.outputs);
	for (const [file, info] of outputs) {
		log(`产物 ${path.relative(ROOT, file)} (${(info.bytes / 1024 / 1024).toFixed(2)} MB)`);
	}
	log(`模块数 ${Object.keys(result.metafile.inputs).length}`);
}

async function main() {
	await ensureSource();
	await ensureVendorDeps();
	await build();
	// info 内置扩展（官方 typescript-language-features 的 Node 版）与宿主 bundle 同目录产出，
	// info 随 dist-electron 一并打包；宿主侧按并列布局定位其 tsserver
	log('构建内置扩展（typescript-language-features Node 版）');
	execFileSync(process.execPath, [path.join(__dirname, 'build-tslf.mjs')], {
		stdio: 'inherit',
		cwd: ROOT,
	});
}

main().catch((error) => {
	console.error('[ext-host-node] 构建失败');
	console.error(error);
	process.exit(1);
});
