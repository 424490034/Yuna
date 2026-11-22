import type { EvalPreludeBinding } from '../eval/evalPreludeHostCore';
import { DSM_JAVASCRIPT_PRELUDE, DSM_PYTHON_PRELUDE } from './prelude';
import { DsmService, type DsmServiceOptions } from './service';

// dsm 预置能力所需的最小服务契约
export interface DsmPreludeService {
  // 分发 dsm 动作
  invoke: (params: unknown) => Promise<unknown>;
}

// 把 dsm 服务包装成 eval 宿主可挂载的 prelude
export function createDsmEvalPrelude(service: DsmPreludeService): EvalPreludeBinding {
  return {
    name: 'dsm',
    javascript: DSM_JAVASCRIPT_PRELUDE,
    python: DSM_PYTHON_PRELUDE,
    invoke: (parameters) => service.invoke(parameters),
  };
}

// 创建 dsm 服务并返回可直接挂载的 prelude
export function openDsmEvalPrelude(options: DsmServiceOptions): {
  service: DsmService;
  prelude: EvalPreludeBinding;
} {
  const service = new DsmService(options);
  return { service, prelude: createDsmEvalPrelude(service) };
}
