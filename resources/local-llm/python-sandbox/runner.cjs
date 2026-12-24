// run_python 工具沙箱：由应用以
//   <electron> --permission --allow-fs-read=<本目录> --allow-fs-read=<pyodide 目录> runner.cjs <pyodide 目录>
// 启动（ELECTRON_RUN_AS_NODE=1，环境已清空）。stdin 读入 {"code": "..."}，在 Pyodide（编译为
// WebAssembly 的 Python，仅内存文件系统）中运行，stdout 输出一行 JSON {"ok","stdout","stderr","result"}。
// 层次：先由 Node 权限模型限制（不可写文件、不可读本目录之外的文件、不可起子进程 / worker /
// addon），Pyodide 加载后再切断 Python 回到 Node 的路径：模块加载、进程绑定、内置模块、fetch
// 等在运行代码前被移除。超时由应用直接杀掉本进程。
'use strict';
const MAX_OUT = 200_000;

// 写出一行 JSON 结果
function reply(obj) {
  process.stdout.write(JSON.stringify(obj) + '\n');
}

// 主流程
async function main() {
  // 权限模型必须已锁死，否则不运行代码
  const perm = process.permission;
  if (!perm || perm.has('fs.write') || perm.has('child') || perm.has('worker')) {
    reply({
      ok: false,
      sandbox: false,
      stderr: 'The Python sandbox could not lock itself down (this Node has no permission model), so the code was not run.',
    });
    return;
  }
  const pyodideDir = process.argv[2];
  const input = await new Promise((resolve, reject) => {
    let text = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (c) => (text += c));
    process.stdin.on('end', () => resolve(text));
    process.stdin.on('error', reject);
  });
  const { code } = JSON.parse(input);
  // Pyodide 的文件系统通过 process.binding 读取 Node 的 fs 常量，权限模型会拒绝，这里只放行常量
  const fsConstants = require('fs').constants;
  process.binding = (name) => {
    if (name === 'constants') return { fs: fsConstants };
    throw new Error('Not available in the sandbox.');
  };
  const Module = require('module');
  const { loadPyodide } = require(require('path').join(pyodideDir, 'pyodide.js'));
  let stdout = '';
  let stderr = '';
  const add = (which) => (s) => {
    if (which === 'out') stdout = (stdout + s + '\n').slice(0, MAX_OUT);
    else stderr = (stderr + s + '\n').slice(0, MAX_OUT);
  };
  const py = await loadPyodide({
    indexURL: pyodideDir + require('path').sep,
    stdout: add('out'),
    stderr: add('err'),
    env: { HOME: '/home/pyodide' },
  });
  // 封锁：运行代码后 Python 再也回不到 Node
  const deny = () => {
    throw new Error('Not available in the sandbox.');
  };
  if (typeof Module.registerHooks === 'function') {
    Module.registerHooks({
      resolve: () => {
        throw new Error('Modules cannot be loaded in the sandbox.');
      },
    });
  } else {
    reply({
      ok: false,
      sandbox: false,
      stderr: 'The Python sandbox could not block module loading here, so the code was not run.',
    });
    return;
  }
  const write = process.stdout.write.bind(process.stdout);
  for (const k of [
    'getBuiltinModule',
    '_linkedBinding',
    'dlopen',
    'kill',
    'chdir',
    'setuid',
    'setgid',
    'seteuid',
    'setegid',
    'setgroups',
    'abort',
  ]) {
    try {
      process[k] = deny;
    } catch {
      // 不可写也没关系
    }
  }
  process.mainModule = undefined;
  try {
    process.env = {};
  } catch {
    // 忽略
  }
  for (const k of [
    'fetch',
    'WebSocket',
    'XMLHttpRequest',
    'EventSource',
    'Request',
    'Response',
    'Headers',
    'FormData',
    'Worker',
    'SharedWorker',
    'navigator',
  ]) {
    try {
      delete globalThis[k];
    } catch {
      // 忽略
    }
  }
  let result = null;
  let ok = true;
  try {
    const value = await py.runPythonAsync(code);
    if (value !== undefined && value !== null) {
      // 布尔值按 Python 风格显示
      result = (
        typeof value === 'boolean'
          ? value
            ? 'True'
            : 'False'
          : String(value && value.toString ? value.toString() : value)
      ).slice(0, MAX_OUT);
      if (value && typeof value.destroy === 'function') value.destroy();
    }
  } catch (e) {
    ok = false;
    // Python 回溯，去掉 Pyodide 自身的栈顶帧
    const msg = String((e && e.message) || e);
    const tb = msg.split('\n');
    const userStart = tb.findIndex((l) => l.includes('File "<exec>"'));
    stderr = (
      stderr +
      (userStart > 0 ? ['Traceback (most recent call last):', ...tb.slice(userStart)].join('\n') : msg)
    ).slice(0, MAX_OUT);
  }
  write(JSON.stringify({ ok, sandbox: true, stdout, stderr, result }) + '\n');
}

main().catch((e) => reply({ ok: false, sandbox: true, stderr: `The sandbox failed: ${(e && e.message) || e}` }));
