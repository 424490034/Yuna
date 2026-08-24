import { defineConfig, createLogger, Logger } from 'vite';
import react from '@vitejs/plugin-react';
import electron from 'vite-plugin-electron';
import renderer from 'vite-plugin-electron-renderer';
import { resolve } from 'path';
import electronmon from 'electronmon';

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
  const electronmon: (options?: ElectronMonOptions) => Promise<ElectronMonInstance>;
  export default electronmon;
}

// electronmon 实例引用，vite 进程退出时用于关闭托管的 Electron 进程
let electronMon: ElectronMonInstance | null = null;

// electronmon 只需在首次构建完成后启动一次（vite-plugin-electron 的 onstart 每次构建都会触发）
let electronMonStarted = false;

// 启动 electronmon：负责 Electron 进程的启动与优雅重启。
// 相比 vite-plugin-electron 的 taskkill 强杀重启（Windows 上会导致单实例互斥量残留、
// 新实例启动失败进而整个开发环境退出），electronmon 通过 IPC 让应用走 app.quit() 优雅退出，
// 等退出事件后重新拉起新进程，从根上消除强杀带来的锁竞争问题。
function startElectronMon() {
  if (electronMonStarted) return;
  electronMonStarted = true;

  // 仅监听构建产物 main.js（主进程文件，触发优雅重启）与 preload.js（刷新窗口）。
  // 不监听源码：确保 vite 构建完成后产物变化才触发重启，避免加载半成品产物。
  // main.js 是 rollup 入口、最后一个写入的文件，触发重启时新产物已完整生成。
  electronmon({
    cwd: __dirname,
    args: ['.', '--no-sandbox'],
    patterns: ['!**/**', 'dist-electron/main/main.js', 'dist-electron/preload/preload.js'],
  })
    .then((instance) => {
      electronMon = instance;
    })
    .catch((err) => {
      console.error('[electronmon] 启动失败:', err);
    });
}

// vite 进程退出时关闭 electronmon 托管的 Electron，避免残留开发窗口
process.on('exit', () => {
  if (electronMon) {
    void electronMon.close();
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

export default defineConfig({
  root: resolve(__dirname, 'src/renderer'),
  publicDir: resolve(__dirname, 'public'),
  base: './',
  customLogger,

  plugins: [
    react(),
    electron([
      {
        entry: resolve(__dirname, 'src/main/main.ts'),
        onstart(options) {
          // info 调试专用：当设置了 YUNA_DEBUG_CDP_PORT 时，向 Electron 注入远程调试端口，
          // info 供外部 agent 通过 CDP 连接驱动真实页面（配合 pnpm start:debug 使用）。
          // info 调试模式下不走 electronmon，直接由 vite-plugin-electron 启动进程注入调试端口
          const debugPort = process.env.YUNA_DEBUG_CDP_PORT;
          if (debugPort) {
            options.startup([
              '.',
              '--no-sandbox',
              `--remote-debugging-port=${debugPort}`,
            ]);
          } else {
            // 首次构建完成后启动 electronmon，之后由 electronmon 监听产物自动优雅重启
            startElectronMon();
          }
        },
        vite: {
          customLogger,
          build: {
            outDir: resolve(__dirname, 'dist-electron/main'),
            rollupOptions: {
              external: isMainProcessExternal,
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
                interop: 'auto',
                exports: 'auto',
                // 在 main.js 最顶部注入 NODE_PATH 设置，确保在任何 require() 之前执行。
                // 这让 asar 内的模块（如 ajv@8）能找到 app.asar.unpacked 中的依赖
                // （json-schema-traverse 等），修复 pnpm 虚拟存储 + asar 导致的模块缺失。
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
        entry: resolve(__dirname, 'src/main/preload.ts'),
        onstart() {
          // preload 重建后由 electronmon 监听 dist-electron/preload/preload.js 变化自动刷新窗口。
          // 此处保持空实现：提供 onstart 可防止 vite-plugin-electron 回退到 startup() 强杀重启
        },
        vite: {
          customLogger,
          build: {
            outDir: resolve(__dirname, 'dist-electron/preload'),
            rollupOptions: {
              external: ['electron'],
              output: {
                format: 'cjs',
                entryFileNames: '[name].js',
              },
            },
          },
        },
      },
    ]),
    renderer(),
  ],

  resolve: {
    // 项目禁止使用路径别名（@/、@main/等），所有导入均为相对路径
    // 保持 resolve 为空，避免误导开发者使用别名
  },

  server: {
    port: 3000,
    strictPort: false,
    host: '0.0.0.0',
  },

  build: {
    outDir: resolve(__dirname, 'dist-electron/renderer'),
    emptyOutDir: true,
    rollupOptions: {
      onwarn(warning, defaultHandler) {
        if (warning.code === 'INVALID_ANNOTATION') {
          return;
        }
        defaultHandler(warning);
      },
      input: {
        index: resolve(__dirname, 'src/renderer/index.html'),
        dlnaRemote: resolve(__dirname, 'src/renderer/dlna-remote.html'),
        fileBrowser: resolve(__dirname, 'src/renderer/file-browser.html'),
        manage: resolve(__dirname, 'src/renderer/manage.html'),
      },
      output: {
        entryFileNames: '[name].js',
        chunkFileNames: 'chunks/[name]-[hash].js',
        assetFileNames: 'assets/[name]-[hash][extname]',
      },
    },
    target: 'esnext',
    minify: 'esbuild',
    sourcemap: false,
  },

  css: {
    modules: {
      localsConvention: 'camelCaseOnly',
    },
    preprocessorOptions: {
      scss: {
        api: 'modern-compiler',
      },
    },
  },

  define: {
    'globalThis.process.type': '"renderer"',
    // info 兼容第三方依赖（如 react-draggable）访问 process.env.XXX
    // info 渲染进程下 process.env 应为空对象，避免访问时抛 TypeError
    'process.env': '{}',
  },
});
