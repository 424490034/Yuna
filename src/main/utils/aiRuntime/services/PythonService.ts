// info Pyodide 驱动的 Python 执行服务
// info 通过 pyodide npm 包在 Node.js 中运行 Python，无需系统 Python
// info WASM 文件在首次调用时自动下载并缓存

import { aiLogger } from '../../logger';
import type { PyodideInterface } from 'pyodide';

const logger = aiLogger;

let pyodideInstance: PyodideInterface | null = null;
let loadPromise: Promise<void> | null = null;

async function ensurePyodide(): Promise<void> {
  if (pyodideInstance) return;
  if (loadPromise) return loadPromise;

  loadPromise = (async () => {
    try {
      const { loadPyodide } = await import('pyodide');
      pyodideInstance = await loadPyodide({
        indexURL: 'https://cdn.jsdelivr.net/pyodide/v0.27.5/full/',
      });
      logger.info('[PythonService] Pyodide 加载完成');
    } catch (error) {
      loadPromise = null;
      throw error;
    }
  })();

  return loadPromise;
}

// info 执行 Python 代码，返回 stdout 输出
// info 若 Pyodide 未初始化则自动按需加载
export async function executePython(code: string, timeoutMs = 60_000): Promise<string> {
  await ensurePyodide();

  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Python 执行超时(${timeoutMs}ms)`));
    }, timeoutMs);

    (async () => {
      try {
        if (!pyodideInstance) throw new Error('Pyodide 未初始化');
        const result = await pyodideInstance.runPythonAsync(code);
        clearTimeout(timer);
        resolve(result != null ? String(result) : '');
      } catch (error) {
        clearTimeout(timer);
        reject(error);
      }
    })();
  });
}

// info 预加载 Pyodide（可在程序启动时主动调用）
export async function preloadPython(): Promise<void> {
  try {
    await ensurePyodide();
    logger.info('[PythonService] Pyodide 预加载完成');
  } catch (error) {
    logger.error('[PythonService] Pyodide 预加载失败:', error);
    throw error;
  }
}

export async function isPythonAvailable(): Promise<boolean> {
  try {
    await ensurePyodide();
    return true;
  } catch {
    return false;
  }
}
