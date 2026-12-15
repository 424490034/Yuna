// CUA MCP 独立入口启动器：开发态直接加载主模块，打包态从 app.asar 内加载主模块。
// 用法：node scripts/dsh-cua-mcp.mjs [--help]
// 打包态：ELECTRON_RUN_AS_NODE=1 <应用可执行文件> <resources>/binaries/dsh-cua-mcp.mjs
// stdout 仅保留 MCP JSON-RPC，诊断信息写入 stderr。
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// 当前脚本路径与目录
const scriptPath = fileURLToPath(import.meta.url);
const scriptDir = dirname(scriptPath);
// 资源根目录（打包态为 <install>/resources）
const resourcesDir = resolve(scriptDir, '..');
// 打包态应用归档路径
const appAsar = join(resourcesDir, 'app.asar');

/** 定位承载打包态运行的应用可执行文件 */
function resolvePackagedExecutable() {
  // 当前进程已运行在 Electron 运行时（含 ELECTRON_RUN_AS_NODE）时直接复用
  if (typeof process.versions?.electron === 'string') {
    return process.execPath;
  }
  // Windows 安装根目录下的产品可执行文件
  const winExecutable = resolve(resourcesDir, '..', 'Yuna.exe');
  if (process.platform === 'win32' && existsSync(winExecutable)) {
    return winExecutable;
  }
  // macOS 应用包内 MacOS 目录下的主可执行文件
  const macExecutable = resolve(resourcesDir, '..', 'MacOS', 'Yuna');
  if (process.platform === 'darwin' && existsSync(macExecutable)) {
    return macExecutable;
  }
  return '';
}

/** 以子进程方式加载 app.asar 内的主模块并透传 stdio */
function launchPackaged() {
  // app.asar 内主模块路径
  const entry = join(appAsar, 'scripts', 'dsh-cua-mcp-main.mjs');
  // 承载运行的应用可执行文件
  const executable = resolvePackagedExecutable();
  if (executable === '') {
    process.stderr.write(
      'cua-mcp: 未找到应用可执行文件，请使用 ELECTRON_RUN_AS_NODE=1 <应用可执行文件> 启动本入口\n',
    );
    process.exit(1);
  }
  // 透传参数与 stdio 的子进程
  const child = spawn(executable, [entry, ...process.argv.slice(2)], {
    stdio: 'inherit',
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
    windowsHide: true,
  });
  child.on('error', (error) => {
    process.stderr.write(`cua-mcp: 启动主模块失败: ${error.message}\n`);
    process.exit(1);
  });
  child.on('exit', (code, signal) => {
    if (signal !== null) {
      process.kill(process.pid, signal);
      return;
    }
    process.exit(code ?? 1);
  });
}

if (existsSync(appAsar)) {
  launchPackaged();
} else {
  // 开发态：直接加载同目录主模块
  await import(pathToFileURL(join(scriptDir, 'dsh-cua-mcp-main.mjs')).href);
}
