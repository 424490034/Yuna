import { defineConfig, createLogger, Logger, Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import electron from 'vite-plugin-electron';
import renderer from 'vite-plugin-electron-renderer';
import { resolve } from 'path';
import fs from 'fs';
import net from 'net';
import electronmon from 'electronmon';
import { yunaScopePlugin } from './scripts/yuna-scope/plugin';
import {
  resolvePreinstalledSkillsLayout,
  syncPreinstalledSkillsIfStale,
} from './src/main/utils/openclaw/utils/preinstalledSkillsFreshness';

// info 开发启动前同步预装技能产物（纯 Node 环境执行，不涉及 Electron 的 isPackaged 判定）：
// info 预装技能部署源是 build/preinstalled-skills（打包产物，不入库），不会随 src/skills
// info 变更自动刷新，新增技能因此进不了部署目录、模型索引里也就看不到。
// info 此处仅在源码检出目录、产物陈旧时重建一次；打包产物不含本地技能源，天然跳过。
// info 同步失败不阻断开发启动：部署流程仍会按现有产物尽力部署。
try {
  const skillsLayout = resolvePreinstalledSkillsLayout(__dirname);
  if (fs.existsSync(skillsLayout.srcSkillsRoot)) {
    const syncResult = syncPreinstalledSkillsIfStale(skillsLayout);
    if (syncResult.rebuilt) {
      console.log(`[preinstalled-skills] ${syncResult.detail}`);
    } else if (!syncResult.detail.startsWith('产物已是最新')) {
      console.warn(`[preinstalled-skills] ${syncResult.detail}`);
    }
  }
} catch (error) {
  console.warn('[preinstalled-skills] 开发态产物同步失败:', error);
}

// info 开发链路 socket 错误兜底：
// info electronmon 的 restart() 在 Windows 上以硬终止方式结束 Electron 进程，
// info 渲染层与开发服务器之间的 TCP 连接随即被内核重置（RST），
// info 开发进程内对应 socket 的 'error' 事件若无监听者，Node 会因未处理错误直接崩溃，
// info 整个开发环境随之退出（上游生态已知同类缺陷模式）。
// info 此处仅对连接中断类错误（ECONNRESET/EPIPE 等）在无监听者时挂空处理器并记录日志，
// info 其他类型错误仍按 Node 默认行为崩溃，不影响业务代码与交付产物；
// info patch 位于模块顶层，生产构建进程同样会被包装，但构建进程无渲染连接场景，无实际影响。
const HARMLESS_SOCKET_ERROR_CODES = new Set([
  'ECONNRESET',
  'EPIPE',
  'ECONNABORTED',
  'ETIMEDOUT',
]);

// info 原始 Socket.emit 引用，包装函数内透传调用
const originalSocketEmit = net.Socket.prototype.emit;

// info 包装 Socket.emit：拦截无监听者的连接中断类错误，防止开发进程崩溃
net.Socket.prototype.emit = function patchedSocketEmit(
  this: net.Socket,
  event: string | symbol,
  ...args: unknown[]
): boolean {
  if (event === 'error' && this.listenerCount('error') === 0) {
    const err = args[0] as { code?: string } | undefined;
    if (err && HARMLESS_SOCKET_ERROR_CODES.has(err.code ?? '')) {
      console.warn(
        `[yuna-dev-guard] 忽略连接中断错误 ${err.code}` +
          ` (local=${this.localAddress}:${this.localPort}` +
          ` remote=${this.remoteAddress}:${this.remotePort})`,
      );
      this.on('error', () => {});
    }
  }
  return originalSocketEmit.call(this, event, ...args);
};

// electronmon 为 CJS 模块且无 TS 类型声明，此处补充最小类型声明
interface ElectronMonOptions {
  cwd?: string;
  args?: string[];
  logLevel?: string;
  patterns?: string[];
}
interface ElectronMonInstance {
  close: () => Promise<void>;
  destroy: () => Promise<void>;
  reload: () => Promise<void>;
  restart: () => Promise<void>;
}
declare module 'electronmon' {
  const electronmon: (
    options?: ElectronMonOptions,
  ) => Promise<ElectronMonInstance>;
  export default electronmon;
}

// electronmon 实例引用，vite 进程退出时用于关闭托管的 Electron 进程
let electronMon: ElectronMonInstance | null = null;

// electronmon 只需在首次构建完成后启动一次（vite-plugin-electron 的 onstart 每次构建都会触发）
let electronMonStarted = false;

// 启动 electronmon：负责 Electron 进程的托管启动与重启。
// 相比 vite-plugin-electron 的 taskkill 强杀重启（Windows 上新实例启动与旧进程终止
// 存在单实例互斥量竞争，导致新实例启动失败进而整个开发环境退出），electronmon
// 重启时会等待旧进程 exit 事件后才拉起新进程，消除竞争窗口。
// args 允许调用方注入额外启动参数（调试模式传入 CDP/Inspector 端口）。
function startElectronMon(args: string[]) {
  if (electronMonStarted) return;
  electronMonStarted = true;

  // 不监听任何文件：主进程重启时序完全由 onstart（构建完成后触发）驱动，
  // 避免 rollup 构建中途写入产物时触发重启、加载到未写完整的 chunk 导致应用崩溃挂死
  electronmon({
    cwd: __dirname,
    args,
    patterns: ['!**/**'],
  })
    .then((instance) => {
      electronMon = instance;
    })
    .catch((err) => {
      console.error('[electronmon] 启动失败:', err);
    });
}

// 主进程优雅重启互斥标志：防止连续构建完成事件并发触发 restart 造成进程管理混乱
let mainRestartInProgress = false;

// 主进程产物重建完成后优雅重启应用（closeApp 后重新拉起进程）。
// 此时 rollup 产物已完整落盘，彻底规避构建中途重启加载半成品 chunk 的竞态；
// 若应用此前已崩溃退出，restart 内部的 init 也会重新拉起进程，兼具自愈能力
function restartElectronMon() {
  // info 自举开发调试：显式禁用主进程自重启，避免外部编辑主进程代码时杀死当前会话
  if (process.env.YUNA_DEV_NO_MAIN_RESTART === '1') return;
  if (!electronMon || mainRestartInProgress) return;
  mainRestartInProgress = true;
  electronMon
    .restart()
    .catch((err) => {
      console.error('[electronmon] 优雅重启失败:', err);
    })
    .finally(() => {
      mainRestartInProgress = false;
    });
}

// 调试就绪标记文件路径（与 src/main/utils/debugReady.ts 中的约定路径保持一致）：
// IDE 专属调试会话（YUNA_DEBUG_STARTUP=ide）写 ready-ide.json，与主窗口会话的 ready.json 并行不冲突
const isIdeOnlyDebugSession = process.env.YUNA_DEBUG_STARTUP === 'ide';
const DEBUG_READY_FILE = resolve(
  __dirname,
  `node_modules/.cache/yuna-debug/${isIdeOnlyDebugSession ? 'ready-ide.json' : 'ready.json'}`,
);

// 是否处于调试模式（与 start:debug 脚本注入的环境变量对应）
const isDebugSession = Boolean(process.env.YUNA_DEBUG_CDP_PORT);

// info 调试模式下 vite 启动即清理上次会话残留的就绪标记：
// info 上次会话若被外部硬杀（强制终止进程树），退出钩子不会执行，残留文件会误导本次轮询；
// info 仅调试模式清理，避免误删并行普通 dev 会话无关文件
if (isDebugSession) {
  try {
    fs.rmSync(DEBUG_READY_FILE, { force: true });
  } catch {
    // 清理失败不影响启动流程
  }
}

// vite 进程退出时关闭 electronmon 托管的 Electron，避免残留开发窗口；
// 同时兜底清理就绪标记文件：electronmon 的 close 在 Windows 上为硬终止，
// 不会触发 Electron 的 will-quit 清理钩子，残留文件会误导下次会话的就绪轮询
process.on('exit', () => {
  if (electronMon) {
    void electronMon.close();
  }
  if (isDebugSession) {
    try {
      fs.rmSync(DEBUG_READY_FILE, { force: true });
    } catch {
      // 清理失败不影响退出流程，下次会话启动时亦会清除残留
    }
  }
});

// 自定义日志器，过滤动态导入和静态导入混合使用的警告
const customLogger: Logger = createLogger();
const originalWarn = customLogger.warn;
customLogger.warn = (msg, options) => {
  // 过滤 vite:reporter 关于动态导入和静态导入混合使用的警告
  if (
    msg.includes('is dynamically imported by') &&
    msg.includes('but also statically imported by')
  ) {
    return;
  }
  originalWarn(msg, options);
};

// info 构建进度日志插件：
// info Rollup 转换阶段默认静默输出，大模块图（本仓库 ~3 万模块）下会数分钟无任何输出，
// info 极易被误判为构建卡死；此处每 10 秒输出一次已转换模块数与当前模块名，
// info 仅在生产构建进程生效（apply: 'build'），不影响 dev 常驻进程。
function createTransformProgressPlugin(): Plugin {
  // 已转换模块计数（每次 buildStart 重置，支持 watch 场景复用）
  let transformedCount = 0;

  // 上一次输出进度的时间戳
  let lastLogAt = 0;

  // 本轮构建起始时间戳，用于输出已耗时
  let startedAt = 0;

  return {
    name: 'yuna:transform-progress',
    apply: 'build',
    buildStart() {
      transformedCount = 0;
      startedAt = Date.now();
      lastLogAt = startedAt;
    },
    transform(_code, id) {
      transformedCount += 1;

      const now = Date.now();
      if (now - lastLogAt < 10_000) return;
      lastLogAt = now;

      // 仅展示文件名，避免超长路径刷屏
      const fileName = id.split(/[\\/]/).pop() ?? id;
      const elapsed = Math.round((now - startedAt) / 1000);
      console.log(
        `[构建进度] ${elapsed}s: 已转换 ${transformedCount} 个模块，当前 ${fileName}`,
      );
    },
  };
}

// 外部化所有 npm 包，运行时从 node_modules 加载
// 这样可选依赖（sqlite3, bufferutil 等）会被自然忽略
// openclaw 相关依赖通过 bundle-openclaw.mjs 和 after-pack.cjs 单独处理
function isMainProcessExternal(id: string): boolean {
  if (!id || id.startsWith('\0')) return false;
  // 相对路径和绝对路径不外部化
  if (id.startsWith('.') || id.startsWith('/') || /^[A-Za-z]:[\\/]/.test(id))
    return false;
  // 项目内部模块不外部化（相对路径已在上方处理）
  // 注意：项目禁止使用路径别名，所有导入均为相对路径，无需额外判断别名前缀

  // 其他所有 npm 包都外部化
  return true;
}

/**
 * 官方 monaco「基础语言」（basic-languages）核心导入改写插件。
 *
 * 背景：IDE 编辑器以裸包名导入 `monaco-editor`，该裸包名已被 alias 指向扩展宿主版
 * `@codingame/monaco-vscode-editor-api`（该包不含任何 Monarch 语言定义，也不含 basic-languages 目录）。
 * 官方 basic-languages 的语言模块以相对路径 `../../editor/editor.api.js` 导入官方 monaco 核心
 * （rollup 打包遗留的 core filler），若不改写会同时产生两个问题：
 * - 把官方 monaco 核心重复打进产物（实测单语言模块即 +4.8MB）；
 * - 语言注册落在与 IDE 编辑器不同的 monaco 实例上，导致 81 种基础语言的语法高亮整体失效。
 *
 * 故仅在 basic-languages 目录内把该相对导入改写到 alias 目标。`vs/language/*`（ts/json/css/html 内置语言服务）
 * 不在改写范围内：那些服务与扩展宿主 override 后的服务冲突（运行期 Missing requestHandler），不应接入。
 */
function createMonacoBasicLanguagesPlugin(): Plugin {
  /** basic-languages 目录判定（含 Windows 分隔符） */
  const BASIC_LANGUAGES_DIR = /monaco-editor[\\/]esm[\\/]vs[\\/]basic-languages[\\/]/;
  /** 指向官方 monaco 核心的相对导入（basic-languages 内仅此两种形态） */
  const CORE_IMPORT = /(["'])(?:\.\.\/)+editor\/editor\.api\.js\1/g;
  return {
    name: 'void:monaco-basic-languages-core',
    enforce: 'pre',
    transform(code, id) {
      if (!BASIC_LANGUAGES_DIR.test(id)) return null;
      const next = code.replace(CORE_IMPORT, '"@codingame/monaco-vscode-editor-api"');
      return next === code ? null : { code: next, map: null };
    },
  };
}

export default defineConfig({
  root: resolve(__dirname, 'src/renderer'),
  publicDir: resolve(__dirname, 'public'),
  base: './',
  customLogger,

  plugins: [
    // info yuna 作用域样式虚拟模块：将 8 个 yuna 源样式改写为 .yuna-scope 作用域后注入
    yunaScopePlugin(),
    // info 渲染层 node 内置模块安全桩（经 renderer 插件官方 resolve.build 通道注入）：
    // info vite-plugin-electron-renderer v1 将内置模块（crypto 等）生成为运行时 require shim，
    // info 而 contextIsolation 窗口的页面世界不存在 require，导入即抛 ReferenceError；
    // info 此处将 crypto 的 shim 替换为惰性 webcrypto 透传桩，
    // info 恢复 Vite 7 时代“导入不报错、未使用的能力不受影响”的行为。
    createTransformProgressPlugin(),
    // info 官方 monaco 内置 UI 汉化改为官方方案：渲染入口在 monaco 模块求值前动态导入官方语言包，
    // info 不再需要构建期 nls 源码改写插件
    // info 基础语言（Monarch）核心导入改写：alias 到扩展宿主版编辑器 API 后仍能注册 81 种基础语言
    createMonacoBasicLanguagesPlugin(),
    react(),
    electron([
      {
        entry: resolve(__dirname, 'src/main/main.ts'),
        onstart() {
          // info 调试专用：当设置了 YUNA_DEBUG_CDP_PORT 时，注入渲染进程 CDP 端口与主进程 Inspector 端口，
          // info 供外部 agent 通过 CDP 驱动真实页面、通过 Inspector 调试主进程（配合 pnpm start:debug 使用）。
          // info 调试与普通模式统一走 electronmon：主进程产物变化时优雅重启，
          // info 避免 vite-plugin-electron 的 taskkill 强杀在 Windows 上引发单实例互斥量残留。
          const args = ['.', '--no-sandbox'];
          const debugPort = process.env.YUNA_DEBUG_CDP_PORT;
          if (debugPort) {
            const inspectPort = process.env.YUNA_DEBUG_INSPECT_PORT || '9229';
            args.push(
              `--remote-debugging-port=${debugPort}`,
              `--inspect=${inspectPort}`,
            );
          }

          // info 首次构建完成后启动 electronmon 托管应用；
          // info 后续重建完成时产物已完整落盘，直接优雅重启加载新主进程代码
          if (!electronMonStarted) {
            startElectronMon(args);
          } else {
            restartElectronMon();
          }
        },
        vite: {
          customLogger,
          build: {
            outDir: resolve(__dirname, 'dist-electron/main'),
            rolldownOptions: {
              external: isMainProcessExternal,
              // info rolldown 在 CJS 输出下常量内联后，若该常量所在模块同时被静态与动态导入，
              // info 生成命名空间时会因符号已从 chunk 中消除而 panic（从 1.2.9 至 1.2.15 均可复现）；
              // info 关闭常量内联规避该缺陷，仅影响优化不影响产物语义。
              optimization: {
                inlineConst: false,
              },
              onwarn(warning, defaultHandler) {
                if (
                  warning.code === 'INVALID_ANNOTATION' &&
                  warning.message.includes('mathjs')
                ) {
                  return;
                }
                defaultHandler(warning);
              },
              output: {
                format: 'cjs',
                entryFileNames: '[name].js',
                chunkFileNames: 'chunks/[name]-[hash].cjs',
                // rolldown-vite@7.3.1 类型声明尚未覆盖 interop（运行时兼容，回退 Rollup 时仍需此配置）
                // @ts-expect-error rolldown 类型声明滞后，待升级补齐后移除
                interop: 'auto',
                exports: 'auto',
                // 在 main.js 最顶部注入 NODE_PATH 设置，确保在任何 require() 之前执行。
                // 这让 asar 内的模块（如 ajv@8）能找到 app.asar.unpacked 中的依赖
                // （json-schema-traverse 等），修复 pnpm 虚拟存储 + asar 导致的模块缺失。
                banner: [
                  '// -- main bundle start uptime (injected by vite.config.ts) --',
                  // info banner 会注入到每个 chunk：只让最早执行的一次（入口）写入，避免后续 chunk 覆盖起点
                  'if (globalThis.__YUNA_MAIN_BUNDLE_UPTIME_MS === undefined) globalThis.__YUNA_MAIN_BUNDLE_UPTIME_MS = Math.round(process.uptime() * 1000);',
                  '// -- NODE_PATH bootstrap (injected by vite.config.ts) --',
                  'const __np = require("path");',
                  'if (process.resourcesPath && __dirname.includes(".asar")) {',
                  '  process.env.NODE_PATH = [',
                  '    __np.join(process.resourcesPath, "app.asar.unpacked", "node_modules"),',
                  '    __np.join(process.resourcesPath, "app.asar.unpacked", "node_modules", "openclaw", "node_modules"),',
                  '    __np.join(process.resourcesPath, "openclaw", "node_modules"),',
                  '  ].join(__np.delimiter);',
                  '  require("module").Module._initPaths();',
                  '}',
                  '// -- end NODE_PATH bootstrap --',
                  '// -- userData bootstrap (injected by vite.config.ts) --',
                  '// userData 定制必须先于任何业务模块加载执行。',
                  '// electron-store 等模块顶层构造时会读取 app.getPath("userData")，',
                  '// 若定制晚于这些模块赋值，就会把真实配置写入用户真实实例目录，导致 IDE 与桌面配置互相污染。',
                  '(() => {',
                  '  const app = require("electron").app;',
                  '  const debugDir = (process.env.YUNA_DEBUG_USER_DATA || "").trim();',
                  '  if (debugDir) {',
                  '    app.setPath("userData", __np.resolve(process.cwd(), debugDir));',
                  '    return;',
                  '  }',
                  '  const packaged = app.isPackaged === true;',
                  '  const cwd = process.cwd();',
                  '  const execDir = __np.dirname(process.execPath);',
                  '  const portableBase = packaged ? execDir : cwd;',
                  '  const portableEnv = (process.env.YUNA_PORTABLE_DIR || "").trim();',
                  '  if (portableEnv) {',
                  '    app.setPath(',
                  '      "userData",',
                  '      __np.isAbsolute(portableEnv)',
                  '        ? __np.normalize(portableEnv)',
                  '        : __np.resolve(portableBase, portableEnv),',
                  '    );',
                  '    return;',
                  '  }',
                  '  let portableRequested = false;',
                  '  let portableArg = null;',
                  '  for (const arg of process.argv) {',
                  '    if (arg === "--portable") {',
                  '      portableRequested = true;',
                  '      portableArg = null;',
                  '    } else if (arg.startsWith("--portable=")) {',
                  '      portableRequested = true;',
                  '      portableArg = arg.slice("--portable=".length).trim() || null;',
                  '    }',
                  '  }',
                  '  if (portableRequested) {',
                  '    const dir = portableArg',
                  '      ? __np.isAbsolute(portableArg)',
                  '        ? __np.normalize(portableArg)',
                  '        : __np.resolve(portableBase, portableArg)',
                  '      : __np.join(portableBase, packaged ? "data" : "portable-data");',
                  '    app.setPath("userData", dir);',
                  '    return;',
                  '  }',
                  '  if (!packaged) {',
                  '    app.setPath("userData", __np.join(app.getPath("appData"), "Yuna-dev"));',
                  '    return;',
                  '  }',
                  '  const fs = require("node:fs");',
                  '  // 安装器数据目录选择（yuna-data.ini：system / yuna_database / custom）',
                  '  let installerMode = "";',
                  '  let installerRoot = "";',
                  '  try {',
                  '    const buf = fs.readFileSync(__np.join(execDir, "yuna-data.ini"));',
                  '    const text = (buf[0] === 0xff && buf[1] === 0xfe ? buf.toString("utf16le", 2) : buf.toString("utf8")).replace(/^\\uFEFF/, "");',
                  '    let section = "";',
                  '    for (const rawLine of text.split("\\n")) {',
                  '      const line = rawLine.trim();',
                  '      if (!line) continue;',
                  '      if (line.startsWith("[") && line.endsWith("]")) { section = line.slice(1, -1).trim().toLowerCase(); continue; }',
                  '      if (section !== "data") continue;',
                  '      const eq = line.indexOf("=");',
                  '      if (eq < 0) continue;',
                  '      const key = line.slice(0, eq).trim().toLowerCase();',
                  '      const value = line.slice(eq + 1).trim();',
                  '      if (key === "mode") installerMode = value.toLowerCase();',
                  '      else if (key === "root") installerRoot = value;',
                  '    }',
                  '  } catch {}',
                  '  // 安装器选择系统默认：保持 Electron 默认 userData（%APPDATA% 下的 Yuna）与系统 TEMP',
                  '  if (installerMode === "system") return;',
                  '  if (installerMode === "custom" && installerRoot && __np.isAbsolute(installerRoot)) {',
                  '    try {',
                  '      fs.mkdirSync(installerRoot, { recursive: true });',
                  '      if (fs.statSync(installerRoot).isDirectory()) {',
                  '        const probe = __np.join(installerRoot, ".yuna-write-probe-" + process.pid + "-" + Date.now());',
                  '        fs.writeFileSync(probe, "");',
                  '        try { fs.unlinkSync(probe); } catch {}',
                  '        app.setPath("userData", installerRoot);',
                  '        return;',
                  '      }',
                  '    } catch {}',
                  '    return;',
                  '  }',
                  '  // 打包版默认使用安装目录同级的 yuna_database；创建或写探测失败则保持 Electron 默认 userData',
                  '  try {',
                  '    const defaultDir = __np.join(__np.dirname(execDir), "yuna_database");',
                  '    fs.mkdirSync(defaultDir, { recursive: true });',
                  '    if (!fs.statSync(defaultDir).isDirectory()) return;',
                  '    const probe = __np.join(defaultDir, ".yuna-write-probe-" + process.pid + "-" + Date.now());',
                  '    fs.writeFileSync(probe, "");',
                  '    try { fs.unlinkSync(probe); } catch {}',
                  '    app.setPath("userData", defaultDir);',
                  '  } catch {',
                  '    // 创建或写入探测失败：保持 Electron 默认 userData（%APPDATA% 下的 Yuna）',
                  '  }',
                  '})();',
                  '// -- end userData bootstrap --',
                ].join('\n'),
              },
            },
          },
        },
      },
      {
        // info 子代理 worker 线程入口：独立产物（与主进程同目录、不参与主 bundle），
        // info 主进程按 __dirname/subagentWorkerEntry.js 以 node:worker_threads 拉起；
        // info 单独构建保证生产打包包含该入口，且不与主进程共享模块实例。
        entry: resolve(
          __dirname,
          'src/main/utils/aiRuntime/ide/subagents/worker/subagentWorkerEntry.ts',
        ),
        onstart() {
          // info worker 入口产物变化无需重启应用：下一次 acquire 创建新 worker 即加载新产物
        },
        vite: {
          customLogger,
          build: {
            outDir: resolve(__dirname, 'dist-electron/main'),
            // info 与主进程产物同目录：构建时不得清空主进程产物
            emptyOutDir: false,
            rolldownOptions: {
              external: isMainProcessExternal,
              output: {
                format: 'cjs',
                entryFileNames: '[name].js',
                chunkFileNames: 'chunks/[name]-[hash].cjs',
                interop: 'auto',
                exports: 'auto',
                // info worker 产物与主进程同样运行在 asar 场景：注入 NODE_PATH 引导，
                // info 保证 pnpm 虚拟存储 + asar.unpacked 下外部依赖可解析
                banner: [
                  '// -- NODE_PATH bootstrap (injected by vite.config.ts) --',
                  'const __np = require("path");',
                  'if (process.resourcesPath && __dirname.includes(".asar")) {',
                  '  process.env.NODE_PATH = [',
                  '    __np.join(process.resourcesPath, "app.asar.unpacked", "node_modules"),',
                  '    __np.join(process.resourcesPath, "app.asar.unpacked", "node_modules", "openclaw", "node_modules"),',
                  '    __np.join(process.resourcesPath, "openclaw", "node_modules"),',
                  '  ].join(__np.delimiter);',
                  '  require("module").Module._initPaths();',
                  '}',
                  '// -- end NODE_PATH bootstrap --',
                ].join('\n'),
              },
            },
          },
        },
      },
      {
        // info 统计重活 worker 线程入口：独立产物（与主进程同目录、不参与主 bundle），
        // info 主进程按 __dirname/statsQueryWorkerEntry.js 以 node:worker_threads 拉起；
        // info 单独构建保证生产打包包含该入口，慢查询不占用主线程事件循环。
        entry: resolve(
          __dirname,
          'src/main/utils/aiRuntime/ide/stats/statsQueryWorkerEntry.ts',
        ),
        onstart() {
          // info worker 入口产物变化无需重启应用：下一次查询创建新 worker 即加载新产物
        },
        vite: {
          customLogger,
          build: {
            outDir: resolve(__dirname, 'dist-electron/main'),
            // info 与主进程产物同目录：构建时不得清空主进程产物
            emptyOutDir: false,
            rolldownOptions: {
              external: isMainProcessExternal,
              output: {
                format: 'cjs',
                entryFileNames: '[name].js',
                chunkFileNames: 'chunks/[name]-[hash].cjs',
                interop: 'auto',
                exports: 'auto',
                // info worker 产物与主进程同样运行在 asar 场景：注入 NODE_PATH 引导，
                // info 保证 pnpm 虚拟存储 + asar.unpacked 下外部依赖可解析
                banner: [
                  '// -- NODE_PATH bootstrap (injected by vite.config.ts) --',
                  'const __np = require("path");',
                  'if (process.resourcesPath && __dirname.includes(".asar")) {',
                  '  process.env.NODE_PATH = [',
                  '    __np.join(process.resourcesPath, "app.asar.unpacked", "node_modules"),',
                  '    __np.join(process.resourcesPath, "app.asar.unpacked", "node_modules", "openclaw", "node_modules"),',
                  '    __np.join(process.resourcesPath, "openclaw", "node_modules"),',
                  '  ].join(__np.delimiter);',
                  '  require("module").Module._initPaths();',
                  '}',
                  '// -- end NODE_PATH bootstrap --',
                ].join('\n'),
              },
            },
          },
        },
      },
      {
        // info Git 状态解析 worker 线程入口：独立产物（与主进程同目录、不参与主 bundle），
        // info 主进程按 __dirname/gitParseWorkerEntry.js 以 node:worker_threads 拉起；
        // info 单独构建保证生产打包包含该入口，大仓库 status 解析不占用主线程事件循环。
        entry: resolve(
          __dirname,
          'src/main/utils/nodeServer/server/ideAsync/gitParseWorkerEntry.ts',
        ),
        onstart() {
          // info worker 入口产物变化无需重启应用：下一次解析创建新 worker 即加载新产物
        },
        vite: {
          customLogger,
          build: {
            outDir: resolve(__dirname, 'dist-electron/main'),
            // info 与主进程产物同目录：构建时不得清空主进程产物
            emptyOutDir: false,
            rolldownOptions: {
              external: isMainProcessExternal,
              output: {
                format: 'cjs',
                entryFileNames: '[name].js',
                chunkFileNames: 'chunks/[name]-[hash].cjs',
                interop: 'auto',
                exports: 'auto',
                // info worker 产物与主进程同样运行在 asar 场景：注入 NODE_PATH 引导，
                // info 保证 pnpm 虚拟存储 + asar.unpacked 下外部依赖可解析
                banner: [
                  '// -- NODE_PATH bootstrap (injected by vite.config.ts) --',
                  'const __np = require("path");',
                  'if (process.resourcesPath && __dirname.includes(".asar")) {',
                  '  process.env.NODE_PATH = [',
                  '    __np.join(process.resourcesPath, "app.asar.unpacked", "node_modules"),',
                  '    __np.join(process.resourcesPath, "app.asar.unpacked", "node_modules", "openclaw", "node_modules"),',
                  '    __np.join(process.resourcesPath, "openclaw", "node_modules"),',
                  '  ].join(__np.delimiter);',
                  '  require("module").Module._initPaths();',
                  '}',
                  '// -- end NODE_PATH bootstrap --',
                ].join('\n'),
              },
            },
          },
        },
      },
      {
        // info Forge diff 解析 worker 线程入口：独立产物（与主进程同目录、不参与主 bundle），
        // info 主进程按 __dirname/forgeDiffWorkerEntry.js 以 node:worker_threads 拉起；
        // info 单独构建保证生产打包包含该入口，大 PR diff 解析与 SQLite 写回不占用主线程事件循环。
        entry: resolve(
          __dirname,
          'src/main/utils/aiRuntime/ide/chat/forgeDiffWorker/forgeDiffWorkerEntry.ts',
        ),
        onstart() {
          // info worker 入口产物变化无需重启应用：下一次解析创建新 worker 即加载新产物
        },
        vite: {
          customLogger,
          build: {
            outDir: resolve(__dirname, 'dist-electron/main'),
            // info 与主进程产物同目录：构建时不得清空主进程产物
            emptyOutDir: false,
            rolldownOptions: {
              external: isMainProcessExternal,
              output: {
                format: 'cjs',
                entryFileNames: '[name].js',
                chunkFileNames: 'chunks/[name]-[hash].cjs',
                interop: 'auto',
                exports: 'auto',
                // info worker 产物与主进程同样运行在 asar 场景：注入 NODE_PATH 引导，
                // info 保证 pnpm 虚拟存储 + asar.unpacked 下外部依赖可解析
                banner: [
                  '// -- NODE_PATH bootstrap (injected by vite.config.ts) --',
                  'const __np = require("path");',
                  'if (process.resourcesPath && __dirname.includes(".asar")) {',
                  '  process.env.NODE_PATH = [',
                  '    __np.join(process.resourcesPath, "app.asar.unpacked", "node_modules"),',
                  '    __np.join(process.resourcesPath, "app.asar.unpacked", "node_modules", "openclaw", "node_modules"),',
                  '    __np.join(process.resourcesPath, "openclaw", "node_modules"),',
                  '  ].join(__np.delimiter);',
                  '  require("module").Module._initPaths();',
                  '}',
                  '// -- end NODE_PATH bootstrap --',
                ].join('\n'),
              },
            },
          },
        },
      },
      {
        // info Web 正文提取 worker 线程入口：独立产物（与主进程同目录、不参与主 bundle），
        // info 主进程按 __dirname/webExtractWorkerEntry.js 以 node:worker_threads 拉起；
        // info 单独构建保证生产打包包含该入口，大页面 Readability/Markdown 提取不占用主线程事件循环。
        entry: resolve(
          __dirname,
          'src/main/utils/ai/tools/openclaw/webFetch/webExtractWorkerEntry.ts',
        ),
        onstart() {
          // info worker 入口产物变化无需重启应用：下一次提取创建新 worker 即加载新产物
        },
        vite: {
          customLogger,
          build: {
            outDir: resolve(__dirname, 'dist-electron/main'),
            emptyOutDir: false,
            rolldownOptions: {
              external: isMainProcessExternal,
              output: {
                format: 'cjs',
                entryFileNames: '[name].js',
                chunkFileNames: 'chunks/[name]-[hash].cjs',
                interop: 'auto',
                exports: 'auto',
                banner: [
                  '// -- NODE_PATH bootstrap (injected by vite.config.ts) --',
                  'const __np = require("path");',
                  'if (process.resourcesPath && __dirname.includes(".asar")) {',
                  '  process.env.NODE_PATH = [',
                  '    __np.join(process.resourcesPath, "app.asar.unpacked", "node_modules"),',
                  '    __np.join(process.resourcesPath, "app.asar.unpacked", "node_modules", "openclaw", "node_modules"),',
                  '    __np.join(process.resourcesPath, "openclaw", "node_modules"),',
                  '  ].join(__np.delimiter);',
                  '  require("module").Module._initPaths();',
                  '}',
                  '// -- end NODE_PATH bootstrap --',
                ].join('\n'),
              },
            },
          },
        },
      },
      {
        // info 下载摘要 worker 线程入口：独立产物（与主进程同目录、不参与主 bundle），
        // info 主进程按 __dirname/downloadHashWorkerEntry.js 以 node:worker_threads 拉起；
        // info 单独构建保证大文件 SHA-256 不占用主线程事件循环。
        entry: resolve(
          __dirname,
          'src/main/utils/aiRuntime/ide/downloads/downloadHashWorkerEntry.ts',
        ),
        onstart() {
          // info worker 入口产物变化无需重启应用：下一次摘要创建新 worker 即加载新产物
        },
        vite: {
          customLogger,
          build: {
            outDir: resolve(__dirname, 'dist-electron/main'),
            emptyOutDir: false,
            rolldownOptions: {
              external: isMainProcessExternal,
              output: {
                format: 'cjs',
                entryFileNames: '[name].js',
                chunkFileNames: 'chunks/[name]-[hash].cjs',
                interop: 'auto',
                exports: 'auto',
                banner: [
                  '// -- NODE_PATH bootstrap (injected by vite.config.ts) --',
                  'const __np = require("path");',
                  'if (process.resourcesPath && __dirname.includes(".asar")) {',
                  '  process.env.NODE_PATH = [',
                  '    __np.join(process.resourcesPath, "app.asar.unpacked", "node_modules"),',
                  '    __np.join(process.resourcesPath, "app.asar.unpacked", "node_modules", "openclaw", "node_modules"),',
                  '    __np.join(process.resourcesPath, "openclaw", "node_modules"),',
                  '  ].join(__np.delimiter);',
                  '  require("module").Module._initPaths();',
                  '}',
                  '// -- end NODE_PATH bootstrap --',
                ].join('\n'),
              },
            },
          },
        },
      },
      {
        // info ZIP 解包 worker 线程入口：独立产物（与主进程同目录、不参与主 bundle），
        // info 主进程按 __dirname/zipExtractWorkerEntry.js 以 node:worker_threads 拉起；
        // info 单独构建保证大归档解包不占用主线程事件循环。
        entry: resolve(
          __dirname,
          'src/main/utils/downloadPlugins/external/zipExtractWorkerEntry.ts',
        ),
        onstart() {
          // info worker 入口产物变化无需重启应用：下一次解包创建新 worker 即加载新产物
        },
        vite: {
          customLogger,
          build: {
            outDir: resolve(__dirname, 'dist-electron/main'),
            // info 与主进程产物同目录：构建时不得清空主进程产物
            emptyOutDir: false,
            rolldownOptions: {
              external: isMainProcessExternal,
              output: {
                format: 'cjs',
                entryFileNames: '[name].js',
                chunkFileNames: 'chunks/[name]-[hash].cjs',
                interop: 'auto',
                exports: 'auto',
                // info worker 产物与主进程同样运行在 asar 场景：注入 NODE_PATH 引导，
                // info 保证 pnpm 虚拟存储 + asar.unpacked 下外部依赖可解析
                banner: [
                  '// -- NODE_PATH bootstrap (injected by vite.config.ts) --',
                  'const __np = require("path");',
                  'if (process.resourcesPath && __dirname.includes(".asar")) {',
                  '  process.env.NODE_PATH = [',
                  '    __np.join(process.resourcesPath, "app.asar.unpacked", "node_modules"),',
                  '    __np.join(process.resourcesPath, "app.asar.unpacked", "node_modules", "openclaw", "node_modules"),',
                  '    __np.join(process.resourcesPath, "openclaw", "node_modules"),',
                  '  ].join(__np.delimiter);',
                  '  require("module").Module._initPaths();',
                  '}',
                  '// -- end NODE_PATH bootstrap --',
                ].join('\n'),
              },
            },
          },
        },
      },
      {
        // info 常驻服务守护进程入口（独立 Node 子进程；以 ELECTRON_RUN_AS_NODE=1 运行）
        // info 单独产物：守护进程必须能脱离应用主进程存活，不能与应用共用 bundle
        entry: resolve(
          __dirname,
          'src/main/utils/aiRuntime/ide/services/daemon/brokerEntry.ts',
        ),
        onstart() {
          // info 守护进程入口不启动应用：仅产出可执行产物
        },
        vite: {
          customLogger,
          build: {
            outDir: resolve(__dirname, 'dist-electron/daemon'),
            rolldownOptions: {
              external: isMainProcessExternal,
              output: {
                format: 'cjs',
                entryFileNames: '[name].js',
                chunkFileNames: 'chunks/[name]-[hash].cjs',
                interop: 'auto',
                exports: 'auto',
              },
            },
          },
        },
      },
      {
        entry: resolve(__dirname, 'src/main/preload.ts'),
        onstart() {
          // info preload 重建完成后刷新所有窗口以加载新脚本（无需重启主进程）。
          // info 提供空启动逻辑可防止 vite-plugin-electron 回退到 startup() 强杀重启
          if (electronMon) void electronMon.reload();
        },
        vite: {
          customLogger,
          build: {
            outDir: resolve(__dirname, 'dist-electron/preload'),
            rolldownOptions: {
              external: ['electron'],
              output: {
                format: 'cjs',
                entryFileNames: '[name].js',
              },
            },
          },
        },
      },
      {
        // info 扩展宿主（Node 进程）子进程引导入口：独立产物，由主进程以 utilityProcess 拉起；
        // info 与编译好的宿主 bundle 同目录（extHostNodeMain.mjs，由 scripts/ext-host-node/build.mjs 产出）
        entry: resolve(__dirname, 'src/main/utils/aiRuntime/ide/extensions/extHostNodeChild.ts'),
        onstart() {
          // info 子进程产物变化无需重启应用：宿主仅在下次连接（页面重载）时重新拉起
        },
        vite: {
          customLogger,
          build: {
            outDir: resolve(__dirname, 'dist-electron/ext-host-node'),
            // info 该目录同时存放宿主 bundle（esbuild 产物），构建时不得清空
            emptyOutDir: false,
            rolldownOptions: {
              external: isMainProcessExternal,
              output: {
                format: 'cjs',
                entryFileNames: '[name].js',
              },
            },
          },
        },
      },
    ]),
    renderer({
      resolve: {
        // info crypto 安全桩：Electron contextIsolation 页面世界无 require，
        // info 仅透传 WebCrypto 能力，未覆盖的属性在使用时才报错
        crypto: {
          type: 'cjs',
          build: async () =>
            [
              'const _crypto = globalThis.crypto;',
              'export default new Proxy(_crypto, {',
              '  get(target, key) {',
              `    if (!(key in target)) throw new Error('[crypto-stub] 渲染层不支持 crypto.' + String(key));`,
              `    const value = target[key];`,
              `    return typeof value === 'function' ? value.bind(target) : value;`,
              '  },',
              '});',
              'export const { randomUUID, getRandomValues, subtle, webcrypto } = _crypto;',
            ].join('\n'),
        },
      },
    }),
  ],

  resolve: {
    // 项目禁止使用源码路径别名（@/、@main/ 等），源码导入一律相对路径。
    // info 此处仅做「依赖包重定向」，不含任何源码别名。
    alias: [
      // info 扩展宿主（@codingame/monaco-vscode-api）要求把裸包名 monaco-editor 指向
      // info @codingame/monaco-vscode-editor-api，否则编辑器与 override 后的语言服务版本不匹配
      // info （运行期报 Missing requestHandler: provideInlayHints 等）。
      // info 用精确匹配（^…$）限定「裸包名」这一种形态：子路径导入（monaco-editor/esm/...）仍解析到官方包，
      // info 使未接入扩展宿主的窗口（openclaw / 项目页 / 设置对话框）继续使用官方 monaco，不受影响。
      { find: /^monaco-editor$/, replacement: '@codingame/monaco-vscode-editor-api' },
      { find: /^echarts-for-react\/lib\/core$/, replacement: 'echarts-for-react/esm/core' },
    ],
  },

  // info 依赖预打包配置：
  // info 扩展宿主（@codingame/monaco-vscode-api 系列）单个包内含数千个 ESM 模块，
  // info dev 态若逐个按需转换并加载，渲染进程主线程会因模块数过多而卡死（CDP 探测表现为 import 永不 resolve）；
  // info 官方要求把这些包纳入预打包（include），由 esbuild 预先合并为少量依赖文件。
  // info 官方 monaco-editor 的裸包名已被 alias 指向 editor-api，其子路径导入（其它窗口的 worker / nls）
  // info 仍解析官方包，故继续排除出预打包以保持既有开发态行为。
  optimizeDeps: {
    include: [
      '@codingame/monaco-vscode-api',
      '@codingame/monaco-vscode-api/extensions',
      '@codingame/monaco-vscode-api/monaco',
      '@codingame/monaco-vscode-editor-api',
      'vscode/localExtensionHost',
      '@codingame/monaco-vscode-configuration-service-override',
      '@codingame/monaco-vscode-files-service-override',
      '@codingame/monaco-vscode-languages-service-override',
      '@codingame/monaco-vscode-extensions-service-override',
      // info 宿主选择器语义改写（桌面语义须早于任何运行位置分配）：该深路径必须与包内实现同处一次预打包，
      // info 否则会被单独转换出第二份模块副本，改写落不到官方实例上（与下方图标注册表同一坑）
      '@codingame/monaco-vscode-extensions-service-override/vscode/vs/workbench/services/extensions/browser/extensionService',
      // info 扩展宿主 Stage 1 spike：进程外宿主模块引用的 @codingame 深路径工具模块，
      // info 未预打包时 dev 态按需转换会卡死（动态 import 永不 resolve，阻塞入口 await）
      '@codingame/monaco-vscode-api/vscode/vs/base/common/event',
      '@codingame/monaco-vscode-api/vscode/vs/base/common/buffer',
      // info Node 进程宿主：宿主模块需导入官方扩展集合类（ExtensionHostExtensions），
      // info 该深路径裸包名显式预打包，避免 dev 态首次转换卡顿
      '@codingame/monaco-vscode-api/vscode/vs/workbench/services/extensions/common/extensions',
      // info Node 进程宿主组装初始化数据时引用的官方深路径模块（宿主协议 + 环境 / 产品 / 遥测等服务标识），
      // info 同为裸包名深路径，未预打包时 dev 态按需转换会卡住入口
      '@codingame/monaco-vscode-api/vscode/vs/base/common/platform',
      '@codingame/monaco-vscode-api/vscode/vs/base/common/resources',
      '@codingame/monaco-vscode-api/vscode/vs/base/common/uri',
      // info 扩展图标字体补链：字体注册表须与官方样式表（iconsStyleSheet）同实例，
      // info 未预打包时深路径会被单独转换出第二份模块副本，注册落空（豆腐块依旧）
      '@codingame/monaco-vscode-api/vscode/vs/platform/theme/common/iconRegistry',
      '@codingame/monaco-vscode-api/vscode/vs/platform/label/common/label.service',
      '@codingame/monaco-vscode-api/vscode/vs/platform/log/common/log.service',
      '@codingame/monaco-vscode-api/vscode/vs/platform/product/common/productService.service',
      '@codingame/monaco-vscode-api/vscode/vs/platform/telemetry/common/telemetry.service',
      '@codingame/monaco-vscode-api/vscode/vs/platform/telemetry/common/telemetryUtils',
      '@codingame/monaco-vscode-api/vscode/vs/platform/userDataProfile/common/userDataProfile.service',
      '@codingame/monaco-vscode-api/vscode/vs/platform/workspace/common/workspace',
      '@codingame/monaco-vscode-api/vscode/vs/platform/workspace/common/workspace.service',
      '@codingame/monaco-vscode-api/vscode/vs/workbench/services/environment/browser/environmentService.service',
      '@codingame/monaco-vscode-api/vscode/vs/workbench/services/log/common/defaultLogLevels.service',
      '@codingame/monaco-vscode-api/vscode/vs/workbench/services/extensions/common/extensionHostProtocol',
      '@codingame/monaco-vscode-model-service-override',
      '@codingame/monaco-vscode-editor-service-override',
      '@codingame/monaco-vscode-textmate-service-override',
      '@codingame/monaco-vscode-layout-service-override',
      '@codingame/monaco-vscode-view-status-bar-service-override',
      // info 扩展存储与用户配置档案栈：tslf 等扩展激活写 setExtensionState 依赖（缺失即激活中断）
      '@codingame/monaco-vscode-storage-service-override',
      '@codingame/monaco-vscode-user-data-profile-service-override',
      '@codingame/monaco-vscode-css-default-extension',
      '@codingame/monaco-vscode-html-default-extension',
      '@codingame/monaco-vscode-javascript-default-extension',
      '@codingame/monaco-vscode-json-default-extension',
      '@codingame/monaco-vscode-typescript-basics-default-extension',
      // info TS 语言特性（tsserver 客户端）改由内置扩展 vscode.typescript-language-features 在
      // info Node 扩展宿主运行（见 extBuiltinExtensions / scripts/ext-host-node/build-tslf.mjs）；
      // info 浏览器版不再装载，故不再需要预打包该包
    ],
    exclude: ['monaco-editor'],
  },

  // info 渲染进程 Web Worker 统一按 ES 模块产出：
  // info 聊天面板的渲染 worker（diff 解析 / Shiki 高亮）内部动态 import shiki 语言包，
  // info iife 产物不支持动态 import 代码分割，必须使用 es 格式才能产出独立 chunk。
  worker: {
    format: 'es',
  },

  server: {
    // info 端口由 PORT 环境变量驱动（多 worktree 各自实例隔离）；strictPort 让冲突显式失败而非静默 +1
    port: Number(process.env.PORT) || 3000,
    strictPort: true,
    host: '0.0.0.0',
    // info 自举调试：YUNA_DEV_NO_HMR=1 时关闭渲染层热更新，避免编辑源码触发页面热更/重载打断当前会话
    ...(process.env.YUNA_DEV_NO_HMR === '1' ? { hmr: false as const } : {}),
    // info 插件路由反代（dev）：dsh 插件客户端按「页面 origin + 路由段」请求插件路由
    //      （/plugins 与 /dsh-* 段，dev 页面在 /packages/ide/ 子路径下），
    //      vite 转发到主进程 nodeServer，再由 nodeServer 反代到 cordis webServer。
    //      目标端口运行时解析：优先 ready-ide.json 的 servePort（直拉实例端口可能非 13114），
    //      缺失回落 13114（vite dev 全流程固定端口）。段名表以 nodeServer 的 webServer
    //      动态路由表为权威，vite 侧仅按官方命名惯例转发：key 以 ^ 开头按正则匹配
    //      （根路径与 dev 子路径两态），零插件硬编码；
    //      子路径两态仅匹配 ide 目录直接子级（/packages/ide/plugins），不吞 src 内模块路径
    proxy: (() => {
      const resolveNodeServerTarget = (): string => {
        const fallback = 'http://127.0.0.1:13114';
        const configuredPort = Number(process.env.YUNA_DEBUG_SERVE_PORT);
        if (Number.isInteger(configuredPort) && configuredPort > 0) {
          return `http://127.0.0.1:${configuredPort}`;
        }
        try {
          const readyPath = resolve(__dirname, 'node_modules/.cache/yuna-debug/ready-ide.json');
          if (fs.existsSync(readyPath)) {
            const ready = JSON.parse(fs.readFileSync(readyPath, 'utf8')) as { servePort?: number };
            if (typeof ready.servePort === 'number' && ready.servePort > 0) {
              return `http://127.0.0.1:${ready.servePort}`;
            }
          }
        } catch {
          // info 读取失败回落固定端口（vite dev 全流程约定）
        }
        return fallback;
      };
      const target = resolveNodeServerTarget();
      // info 目标仅在 vite 启动时解析一次（ electron 启动晚于 vite 时 ready 文件未及生成即回落 13114）
      // eslint-disable-next-line no-console
      console.log(`[vite] 插件路由反代目标 nodeServer: ${target}`);
      return {
        // info 官方插件客户端常把同源 API 写死为 /api/<plugin>/*；开发页 origin 是 Vite，
        //      必须交给 nodeServer 由「宿主路由优先 + webServer 已登记路由」统一裁决。
        //      生产页本就由 nodeServer 承载，此规则只补齐 dev 语义差异。
        '^/api(/|$)': { target, changeOrigin: false },
        // info 插件 connection.fetch 精确路由（nodeServer 挂在 /plugin-api 下）与页面相对插件 API
        '^/plugin-api(/|$)': { target, changeOrigin: false },
        '^/packages/ide/api(/|$)': { target, changeOrigin: false },
        '^/packages/ide/ide\\.html/api(/|$)': { target, changeOrigin: false },
        '^/plugins(/|$)': { target, changeOrigin: false },
        '^/dsh-[a-z0-9-]+(/|$)': { target, changeOrigin: false },
        // info 点前缀插件路由（如 dsh-orb 的 /.dsh-orb）：首段以点开头，dsh-* 规则不命中，单列转发
        '^/\\.dsh-[a-z0-9-]+(/|$)': { target, changeOrigin: false },
        '^/packages/ide/plugins(/|$)': { target, changeOrigin: false },
        '^/packages/ide/dsh-[a-z0-9-]+(/|$)': { target, changeOrigin: false },
        '^/packages/ide/\\.dsh-[a-z0-9-]+(/|$)': { target, changeOrigin: false },
        // info 插件客户端 bundle 以页面 baseURI 推导挂载前缀（mountPrefixOf 取 pathname 去尾斜杠），
        //      dev 页面 pathname 是 /packages/ide/ide.html（含文件名）→ 插件路由形如
        //      /packages/ide/ide.html/dsh-xxx/...；nodeServer 反代按后缀 dsh-段识别，
        //      此规则仅把该形态转发给 nodeServer（vite 其余同前缀路径不受影响）
        '^/packages/ide/ide\\.html/dsh-[a-z0-9-]+(/|$)': { target, changeOrigin: false },
        '^/packages/ide/ide\\.html/\\.dsh-[a-z0-9-]+(/|$)': { target, changeOrigin: false },
        '^/packages/ide/ide\\.html/plugins(/|$)': { target, changeOrigin: false },
      };
    })(),
  },

  build: {
    outDir: resolve(__dirname, 'dist-electron/renderer'),
    emptyOutDir: true,
    rolldownOptions: {
      onwarn(warning, defaultHandler) {
        if (warning.code === 'INVALID_ANNOTATION') {
          return;
        }
        defaultHandler(warning);
      },
      input: {
        index: resolve(__dirname, 'src/renderer/index.html'),
        // info 辅助窗口独立轻量入口：各自只装配所需模块，不加载主应用入口（monaco/shiki/antd-x 等）
        wallpaper: resolve(__dirname, 'src/renderer/wallpaper.html'),
        screenshots: resolve(__dirname, 'src/renderer/screenshots.html'),
        kkDesktop: resolve(__dirname, 'src/renderer/kk-desktop.html'),
        recorderFull: resolve(__dirname, 'src/renderer/recorder-full.html'),
        dlnaRemote: resolve(__dirname, 'src/renderer/dlna-remote.html'),
        fileBrowser: resolve(__dirname, 'src/renderer/file-browser.html'),
        manage: resolve(__dirname, 'src/renderer/manage.html'),
        ide: resolve(__dirname, 'src/renderer/packages/ide/ide.html'),
        // info Super-agent（OSA vendored）独立入口：自有样式 + App 原样挂载，网络走 /osa 代理
        osa: resolve(__dirname, 'src/renderer/packages/osa/osa.html'),
      },
      output: {
        entryFileNames: '[name].js',
        chunkFileNames: 'chunks/[name]-[hash].js',
        assetFileNames: 'assets/[name]-[hash][extname]',
        // info 重依赖分包，避免 ide 入口产物过大。
        // info 注意：vite/rolldown 的 codeSplitting 分组默认会把每个分组的传递依赖一并吞并
        // info （includeDependenciesRecursively 默认 true），导致 monaco 分组连带 React 等共享库；
        // info 轻量入口（截图/桌宠/壁纸）为了取用共享库就会静态加载整个 monaco 重包，故显式关闭递归。
        // info 预载辅助函数（__vitePreload）同理必须单独成块，否则动态导入的轻量窗口会连带重包。
        codeSplitting: {
          includeDependenciesRecursively: false,
          groups: [
            {
              name: 'vite-preload',
              test: /vite[\\/]preload-helper/,
              priority: 100,
            },
            {
              name: 'vite-preload-polyfill',
              test: /vite[\\/]modulepreload-polyfill/,
              priority: 100,
            },
            // monaco 编辑器及其 React 封装
            { name: 'monaco', test: /monaco-editor/, priority: 10 },
            // xterm 终端核心与全部插件
            { name: 'xterm', test: /@xterm/, priority: 10 },
            // shiki 代码高亮核心与语言/主题包
            { name: 'shiki', test: /(shiki|@shikijs)/, priority: 10 },
            // markdown 渲染链路（react-markdown 及 unified 生态）
            // info 组内正则必须覆盖全部直接依赖：includeDependenciesRecursively: false 时
            // info 组内模块的未命中依赖会留在主 App chunk，形成 markdown→App 静态边，
            // info 轻量窗口动态加载聊天面板时预取表将连带整个主 App chunk（6.6MB 重包）
            // info 漏网包实例：rehype-katex 在组内但 katex 留 App；hast-util-raw 在组内但
            // info parse5 留 App；micromark-extension-gfm-autolink-literal 在组内但
            // info get-east-asian-width 留 App；hast-util-to-jsx-runtime 在组内但 web-namespaces 留 App
            {
              name: 'markdown',
              // info bail/ccount/unified/hast 需路径边界限定：纯词会误伤项目源码
              // info （ccount 命中 account、unified 命中 unifiedStreamSender 等 IDE 模块，
              // info 这些模块引 monaco/设置链，会把重包边带回 markdown 组）
              // info stringify-entities 前缀是连字符（[/.]entities 边界不命中）、
              // info html-void-elements 无既有模式：两者漏网会落入杂组 esm chunk，
              // info 与 mdast-util-from-markdown 形成 markdown↔esm 循环 chunk 对
              test: /(react-markdown|remark-|rehype-|micromark|mdast-|[/.]hast[/.@-]|hastscript|unist|vfile|[/.]unified[/.@]|decode\.entities|[/.]entities[/.@]|numeric-character-reference|character-entitie|character-reference|parse-entities|is-decimal|is-hexadecimal|is-alphabetical|is-alphanumerical|parse5|katex|get-east-asian-width|web-namespaces|property-information|space-separated-tokens|comma-separated-tokens|style-to-js|style-to-object|inline-style-parser|html-url-attributes|html-void-elements|stringify-entities|zwitch|trim-lines|[/.]bail[/.@]|[/.]ccount[/.@]|devlop|is-plain-obj|remend|longest-streak|trough|escape-string-regexp|markdown-table|estree-|decamelize|react-dom[/-]server|pretext|structured-clone|@ungap|deepmerge|[/.]extend[/.@]|lowlight|highlight\.js|@highlightjs)/,
              priority: 10,
            },
            // 图表依赖（recharts 及其 d3 底层）
            // info 组内正则必须覆盖 recharts 的全部直接依赖（react-smooth/internmap/
            // info eventemitter3/tiny-invariant）：漏网依赖会落进业务 chunk（如费用面板），
            // info 形成 charts↔业务 chunk 循环 chunk 对，生产态懒初始化 TDZ
            // info（报错形态：TypeError: o is not a function，模型计价页崩溃）
            {
              name: 'charts',
              test: /(recharts|victory-vendor|d3-|react-smooth|internmap|eventemitter3|tiny-invariant)/,
              priority: 10,
            },
            // info decimal.js-light 独立成组：recharts（数值刻度）与业务（antd InputNumber
            // info 计价输入）共用；留在业务 chunk 会形成 charts↔业务 chunk 互引环
            {
              name: 'decimal',
              test: /decimal\.js-light/,
              priority: 9,
            },
            // info lodash 独立成组：recharts/app 共用，若留在业务 chunk 会与 charts 组
            // info 互引成环；独立组内只含 lodash 自身（无出边），app 与 charts 均单向导入
            {
              name: 'lodash',
              test: /lodash/,
              priority: 9,
            },
          ],
        },
      },
    },
    target: 'esnext',
    sourcemap: false,
  },

  css: {
    modules: {
      localsConvention: 'camelCaseOnly',
    },
    preprocessorOptions: {
      scss: {
        // rolldown-vite@7.3.1 类型声明尚未覆盖 sass api 选项（运行时兼容）
        // @ts-expect-error rolldown 类型声明滞后，待升级补齐后移除
        api: 'modern-compiler',
      },
    },
  },

  define: {
    'globalThis.process.type': '"renderer"',
    // info 渲染层 process 垫片必须补 versions：部分扩展以
    // info `typeof process === 'object' && process.versions.node` 判定是否 Web 环境，
    // info 仅垫 type/env 时该表达式会因 versions 为 undefined 抛 TypeError 致扩展激活失败；
    // info 置空对象使 versions.node 为 undefined，判定结果回到 Web（与真实浏览器语义一致）
    'globalThis.process.versions': '{}',
    // info 兼容第三方依赖（如 react-draggable）访问 process.env.XXX
    // info 渲染进程下 process.env 应为空对象，避免访问时抛 TypeError
    'process.env': '{}',
  },
});
