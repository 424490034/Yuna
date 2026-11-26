// 内置扩展构建脚本：官方 typescript-language-features（Node 版）
//
// 为什么需要它：该扩展的 `main` 入口是 Node 版，运行于 Node 扩展宿主，tsserver 以 Node 方式
// 加载 TS 插件——扩展声明的 `contributes.typescriptServerPlugins`（styled-components 的 CSS
// 属性补全即依赖 @styled/typescript-styled-plugin）由此生效。浏览器（browser 入口）版走 web
// tsserver，其插件加载器要求插件自身声明 `browser` 字段，仅声明 `main` 的 TS 插件会被直接拒绝。
// 故此处按 VS Code 桌面版口径提供 Node 版内置扩展，而非在浏览器环境打补丁。
//
// 产物布局（与官方 `extensions/` 目录同构——宿主按并列关系定位 tsserver）：
//   dist-electron/ext-host-node/builtin-extensions/
//     typescript-language-features/   ← 扩展目录（package.json + out/extension.js）
//     node_modules/typescript/        ← tsserver（官方 versionProvider 取 `<扩展目录>/../node_modules/typescript`）
//
// 幂等：源码 / 依赖 / 产物已存在时跳过对应步骤。
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..', '..');

/** 与 workbench 侧 @codingame/monaco-vscode-api 内嵌的 VS Code 版本严格一致（避免 RPC typeId 不一致） */
const VSCODE_COMMIT = '7debcd0e2acdea1c52de81bf9ee1620444407dda';
/** 该 commit 对应的 VS Code 版本（仅用于缓存命名与日志） */
const VSCODE_VERSION = '1.138.0';
/** 官方 tslf 扩展名（publisher/name 由官方清单固定） */
const TSLF_NAME = 'typescript-language-features';
/** tsserver 宿主版本：独立 vendor，避免与前端 TS 版本耦合 */
const TYPESCRIPT_VERSION = '5.9.3';

const CACHE = path.join(ROOT, 'node_modules', '.cache');
const SRC_ARCHIVE = path.join(CACHE, `vscode-${VSCODE_VERSION}.tar.gz`);
/** 官方 tslf 源码目录（从 tarball 单独解压） */
const TSLF_SRC_DIR = path.join(
	CACHE,
	`vscode-${VSCODE_VERSION}`,
	`vscode-${VSCODE_COMMIT}`,
	'extensions',
	TSLF_NAME
);
/** 构建期依赖隔离目录（不污染项目依赖） */
const BUILD_DEPS_DIR = path.join(ROOT, 'vendor', 'ext-host-node', 'tslf-build');
/** 内置扩展根（产物；与宿主 bundle 同目录，随 dist-electron 一并打包） */
const BUILTIN_ROOT = path.join(ROOT, 'dist-electron', 'ext-host-node', 'builtin-extensions');
const EXT_OUT_DIR = path.join(BUILTIN_ROOT, TSLF_NAME);
const TS_OUT_DIR = path.join(BUILTIN_ROOT, 'node_modules', 'typescript');

/** 需要随扩展一并产出的资源（源码 / 构建配置 / 测试工作区不产出） */
const COPY_WHITELIST = ['package.json', 'package.nls.json', 'README.md', 'media', 'resources', 'schemas'];

/** 构建期依赖清单（含官方 dependencies 与 esbuild 无法静态解析的传递依赖） */
const BUILD_DEPS = {
	// info 官方 tslf 的 dependencies
	'@vscode/extension-telemetry': '^0.9.8',
	'@vscode/sync-api-client': '^0.7.2',
	'@vscode/sync-api-common': '^0.7.2',
	'@vscode/sync-api-service': '^0.7.3',
	'@vscode/ts-package-manager': '^0.0.2',
	'jsonc-parser': '^3.2.0',
	semver: '7.5.2',
	'vscode-tas-client': '^0.1.84',
	'vscode-uri': '^3.0.3',
	// info @vscode/extension-telemetry 的未声明依赖（其 CJS / ESM 变体均 import 它），缺失即解析失败
	'@microsoft/applicationinsights-common': '^3.3.4',
	// info tsserver 宿主：独立 vendor
	typescript: TYPESCRIPT_VERSION,
};

/** 日志 */
function log(msg) {
	console.log(`[ext-host-node:tslf] ${msg}`);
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

/**
 * 解压用的 tar 可执行文件与附加参数
 *
 * info Windows 下必须优先使用系统自带 tar.exe（bsdtar）：Git Bash / MSYS 环境的 PATH 上
 * info 的 `tar` 是 GNU tar，它会把 `D:\...` 的盘符冒号当成远程主机分隔符，报
 * info "Cannot connect to D: resolve failed" 而解压失败；bsdtar 能正确识别 Windows 路径。
 * info 仅当系统 tar.exe 缺失时才回退 PATH 上的 tar，并以 --force-local 规避同一问题。
 */
function resolveTarBin() {
	if (process.platform !== 'win32') {
		return { bin: 'tar', extraArgs: [] };
	}
	const systemTar = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe');
	if (fs.existsSync(systemTar)) {
		return { bin: systemTar, extraArgs: [] };
	}
	return { bin: 'tar', extraArgs: ['--force-local'] };
}

/** 确保官方 tslf 源码已就绪（缓存 tarball + 解压出该扩展目录） */
async function ensureSource() {
	if (fs.existsSync(path.join(TSLF_SRC_DIR, 'package.json'))) {
		return;
	}
	if (!fs.existsSync(SRC_ARCHIVE)) {
		await download(`https://codeload.github.com/microsoft/vscode/tar.gz/${VSCODE_COMMIT}`, SRC_ARCHIVE);
	}
	log(`解压源码到 ${path.relative(ROOT, TSLF_SRC_DIR)}`);
	const extractRoot = path.join(CACHE, `vscode-${VSCODE_VERSION}`);
	fs.mkdirSync(extractRoot, { recursive: true });
	const tar = resolveTarBin();
	execFileSync(
		tar.bin,
		[
			...tar.extraArgs,
			'-xzf',
			SRC_ARCHIVE,
			'-C',
			extractRoot,
			`vscode-${VSCODE_COMMIT}/extensions/${TSLF_NAME}`,
		],
		{ stdio: 'inherit' }
	);
	if (!fs.existsSync(path.join(TSLF_SRC_DIR, 'package.json'))) {
		throw new Error('源码解压后仍缺少 typescript-language-features/package.json');
	}
}

/** 确保构建期依赖已就绪（隔离目录内一次性装全，避免逐包安装互相覆盖依赖树） */
async function ensureBuildDeps() {
	const typescriptPkg = path.join(BUILD_DEPS_DIR, 'node_modules', 'typescript', 'package.json');
	const appinsightsPkg = path.join(
		BUILD_DEPS_DIR,
		'node_modules',
		'@microsoft',
		'applicationinsights-common',
		'package.json'
	);
	if (fs.existsSync(typescriptPkg) && fs.existsSync(appinsightsPkg)) {
		return;
	}
	fs.mkdirSync(BUILD_DEPS_DIR, { recursive: true });
	// info 隔离目录是一次性产物：上次安装被中断会在 node_modules 留下半成品，npm 在其上做
	// info 替换式再安装须先删除既有目录，Windows 下删除与残留句柄（并行进程 / 杀毒扫描）叠加
	// info 会报 ENOTEMPTY 中断打包；先整体清空，让安装从确定状态开始（带重试兜底瞬时句柄占用）
	fs.rmSync(path.join(BUILD_DEPS_DIR, 'node_modules'), {
		recursive: true,
		force: true,
		maxRetries: 10,
		retryDelay: 100,
	});
	fs.writeFileSync(
		path.join(BUILD_DEPS_DIR, 'package.json'),
		JSON.stringify(
			{
				name: 'tslf-build-deps',
				private: true,
				version: '0.0.0',
				description: '官方 typescript-language-features（Node 版）构建期依赖，与项目依赖隔离',
				dependencies: BUILD_DEPS,
			},
			null,
			2
		),
		'utf-8'
	);
	log('安装构建期依赖到 vendor（隔离目录）');
	// info Windows 上 `npm.cmd` 是批处理文件：Node 的 CVE-2024-27980 缓解下必须以 shell 执行，
	// info 否则 spawnSync 直接抛 EINVAL
	execFileSync('npm', ['install', '--ignore-scripts', '--no-audit', '--no-fund'], {
		stdio: 'inherit',
		cwd: BUILD_DEPS_DIR,
		shell: process.platform === 'win32',
	});
}

/** 复制官方扩展的清单与资源（源码 / 构建配置 / 测试工作区不产出） */
function copyExtensionResources() {
	for (const name of COPY_WHITELIST) {
		const from = path.join(TSLF_SRC_DIR, name);
		if (!fs.existsSync(from)) {
			continue;
		}
		fs.cpSync(from, path.join(EXT_OUT_DIR, name), { recursive: true });
	}
}

/**
 * 编译 Node 版扩展（照官方口径：**逐文件转译，不打包依赖**）。
 *
 * 为什么不能 bundle：被内联的第三方 CJS/UMD 依赖会在模块加载期执行自己的
 * `module.exports = ...`（如 vscode-tas-client 的 UMD 包装），从而**覆盖入口的导出**，
 * 使宿主读不到 `activate`（扩展表面"激活成功"、实际 activateCallTime 恒为 -1、
 * 语言特性 provider 一个都不注册）。官方扩展目录本就是多文件 + 自带 node_modules 的布局，
 * 这里照此产出即可规避该问题。
 */
async function buildExtension() {
	// info 清空旧产物：早期 bundle 版产物为单文件，残留会让多文件产物与旧文件混用；
	// info 大目录删除在 Windows 下可能被瞬时句柄占用，带重试避免 ENOTEMPTY 打包中断
	fs.rmSync(path.join(EXT_OUT_DIR, 'out'), { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
	fs.mkdirSync(EXT_OUT_DIR, { recursive: true });
	const srcDir = path.join(TSLF_SRC_DIR, 'src');
	log(`转译 ${path.relative(ROOT, srcDir)}（多文件，依赖保留为 require）`);
	const result = await esbuild.build({
		// info 以扩展源码目录为工作目录，避免 node_modules 缓存经 junction 指向其他工作区时
		// info 绝对入口相对工作目录落在根外，导致 outbase 失效并把产物写进 _.._ 深层目录
		entryPoints: ['src/**/*.ts'],
		bundle: false,
		platform: 'node',
		format: 'cjs',
		sourcemap: true,
		target: ['es2024'],
		// info 源码里的 `import('./x')` 若保留为 ESM 动态导入，Node 解析时**不补 .js 扩展名**
		// info （实测报 Cannot find module '.../out/languageFeatures/tsconfig'），
		// info 语言特性 provider 注册所在的惰性模块因此永远加载不到；降级为 CJS require 即可按
		// info Node 的 CommonJS 解析规则自动补扩展名
		supported: { 'dynamic-import': false },
		// info 官方清单 `main: "./out/extension"`，产物必须落在扩展目录的 out/ 下
		outbase: 'src',
		outdir: path.join(EXT_OUT_DIR, 'out'),
		absWorkingDir: TSLF_SRC_DIR,
		logLevel: 'warning',
		metafile: true,
	});
	log(`产物文件数 ${Object.keys(result.metafile.outputs).length}`);
}

/** 拷贝运行期依赖到扩展目录内 node_modules（官方扩展布局：宿主按扩展目录解析 require） */
function copyDependencies() {
	const from = path.join(BUILD_DEPS_DIR, 'node_modules');
	const to = path.join(EXT_OUT_DIR, 'node_modules');
	if (fs.existsSync(path.join(to, 'jsonc-parser', 'package.json'))) {
		return;
	}
	log('拷贝运行期依赖到扩展目录 node_modules');
	// info tsserver 由与扩展目录并列的 node_modules/typescript 提供（官方 versionProvider 口径），
	// info 扩展自身 node_modules 内不需要；用 filter 在拷贝源头排除，避免「拷贝数千文件后立即删除」
	// info 在 Windows 上被杀毒/索引器瞬时持有新写入文件句柄，rmSync 无重试时高频触发 ENOTEMPTY 打包中断
	const tsSrcDir = path.join(from, 'typescript');
	fs.cpSync(from, to, {
		recursive: true,
		dereference: true,
		filter: (src) => src !== tsSrcDir && !src.startsWith(`${tsSrcDir}${path.sep}`),
	});
	// info 历史构建可能残留 typescript 旧目录；带重试兜底清理（Node 对 ENOTEMPTY/EBUSY/EPERM 自动重试）
	fs.rmSync(path.join(to, 'typescript'), { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}

/** 产出 tsserver 宿主（独立 vendor 的 typescript，与扩展目录并列） */
function copyTypeScript() {
	const from = path.join(BUILD_DEPS_DIR, 'node_modules', 'typescript');
	if (!fs.existsSync(path.join(from, 'package.json'))) {
		throw new Error('构建期依赖缺少 typescript');
	}
	if (fs.existsSync(path.join(TS_OUT_DIR, 'lib', 'tsserver.js'))) {
		return;
	}
	log('产出 tsserver（typescript）');
	fs.mkdirSync(path.dirname(TS_OUT_DIR), { recursive: true });
	fs.cpSync(from, TS_OUT_DIR, { recursive: true });
}

/** 校验产物完整（缺一即构建失败，避免产出不可用的内置扩展） */
function verifyOutput() {
	const required = [
		path.join(EXT_OUT_DIR, 'package.json'),
		path.join(EXT_OUT_DIR, 'out', 'extension.js'),
		path.join(TS_OUT_DIR, 'lib', 'tsserver.js'),
		path.join(TS_OUT_DIR, 'lib', 'tsserverlibrary.js'),
	];
	const missing = required.filter((p) => !fs.existsSync(p));
	if (missing.length) {
		throw new Error(`产物不完整，缺少：${missing.map((p) => path.relative(ROOT, p)).join(', ')}`);
	}
	// info 入口必须把 activate 交给宿主：ESM 源码经 esbuild 转 CJS 后写成
	// info `module.exports = __toCommonJS(...)` + `activate: () => ...`；若模块被内联依赖
	// info 覆盖 module.exports，宿主读不到 activate，表现为「激活成功但 activate 从未调用、语言特性全无」
	const entryText = fs.readFileSync(path.join(EXT_OUT_DIR, 'out', 'extension.js'), 'utf-8');
	if (!/activate/.test(entryText) || !/(__toCommonJS|exports\.activate\s*=)/.test(entryText)) {
		throw new Error('产物入口缺少 activate 导出（module.exports 可能被内联依赖覆盖）');
	}
	const manifest = JSON.parse(fs.readFileSync(path.join(EXT_OUT_DIR, 'package.json'), 'utf-8'));
	log(`内置扩展就绪：${manifest.publisher}.${manifest.name}@${manifest.version}（main=${manifest.main}）`);
}

async function main() {
	await ensureSource();
	await ensureBuildDeps();
	copyExtensionResources();
	await buildExtension();
	copyDependencies();
	copyTypeScript();
	verifyOutput();
}

main().catch((error) => {
	console.error('[ext-host-node:tslf] 构建失败');
	console.error(error);
	process.exit(1);
});
