import type { EvalCellRequest, EvalCellResult, EvalKernelOptions } from './evalTypes';
import { createJsKernel } from './jsKernelCore';
import type { JsKernel } from './jsKernelCore';

// 对上层暴露的 Eval 服务
export interface EvalService {
  runCell: (request: EvalCellRequest) => Promise<EvalCellResult>;
  dispose: () => void;
}

// 门面共享服务实例
let sharedService: Promise<EvalService> | null = null;

// 创建独立 Eval 服务，供工具或 RPC 按会话使用
export async function createEvalService(options: EvalKernelOptions = {}): Promise<EvalService> {
  const kernel: JsKernel = await createJsKernel(options);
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
