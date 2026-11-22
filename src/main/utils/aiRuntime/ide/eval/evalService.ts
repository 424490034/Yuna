import type { EvalCellRequest, EvalCellResult, EvalKernelOptions } from './evalTypes';
import { createJsKernel } from './jsKernelCore';
import type { JsKernel } from './jsKernelCore';
import { createPythonKernel } from './pythonRunnerCore';
import type { PythonKernelOptions } from './pythonRunnerCore';

// 对上层暴露的 Eval 服务
export interface EvalService {
  runCell: (request: EvalCellRequest) => Promise<EvalCellResult>;
  dispose: () => void;
}

// 门面依赖的内核能力
interface EvalKernelLike {
  runCell: (request: EvalCellRequest) => Promise<EvalCellResult>;
  dispose: () => void;
}

// 门面共享服务实例
let sharedService: Promise<EvalService> | null = null;

// 用内核构造门面服务并守护生命周期
function wrapKernel(kernel: EvalKernelLike): EvalService {
  let disposed = false;

  // 执行单元格前检查服务生命周期
  const runCell = async (request: EvalCellRequest): Promise<EvalCellResult> => {
    if (disposed) {
      throw new Error('Eval 服务已释放');
    }
    return kernel.runCell(request);
  };

  // 释放底层内核
  const dispose = (): void => {
    if (disposed) {
      return;
    }
    disposed = true;
    kernel.dispose();
  };

  return { runCell, dispose };
}

// 创建独立 JS Eval 服务，保持默认内核不变
export async function createEvalService(options: EvalKernelOptions = {}): Promise<EvalService> {
  const kernel: JsKernel = await createJsKernel(options);
  return wrapKernel(kernel);
}

// 创建独立 Python Eval 服务，Python 必须显式启用
export async function createPythonEvalService(
  options: PythonKernelOptions = {},
): Promise<EvalService> {
  const kernel = await createPythonKernel(options);
  return wrapKernel(kernel);
}

// 获取共享门面服务，创建失败时允许下次重试
async function getSharedEvalService(): Promise<EvalService> {
  if (!sharedService) {
    sharedService = createEvalService();
  }
  try {
    return await sharedService;
  } catch (error) {
    sharedService = null;
    throw error;
  }
}

// 通过共享门面执行单元格，保持跨调用会话状态
export async function runEvalCell(request: EvalCellRequest): Promise<EvalCellResult> {
  const service = await getSharedEvalService();
  return service.runCell(request);
}

// 重置共享门面服务，下一次调用会重建持久会话
export async function resetEvalService(): Promise<void> {
  const existing = sharedService;
  sharedService = null;
  if (!existing) {
    return;
  }
  const service = await existing.catch(() => null);
  service?.dispose();
}
