/**
 * 本地 LLM 管理页测试共用的夹具加载与控制器桩。
 */
import validSnapshotJson from '../../../../../../../../shared/localLlm/fixtures/snapshot.valid.json';
import unavailableSnapshotJson from '../../../../../../../../shared/localLlm/fixtures/snapshot.unavailable.valid.json';
import type {
  LocalLlmModelSummary,
  LocalLlmSnapshot,
} from '../../../../../../../../shared/localLlm/contracts';
import { validateLocalLlmSnapshot } from '../../../../../../../../shared/localLlm/validation';
import type { LocalLlmController } from '../../hooks/useLocalLlmController';

// 校验并返回契约快照夹具
export function parseSnapshotFixture(raw: unknown): LocalLlmSnapshot {
  const parsed = validateLocalLlmSnapshot(raw);
  if (!parsed.ok) {
    throw new Error('invalid snapshot fixture');
  }
  return parsed.value;
}

// 就绪快照夹具
export const READY_SNAPSHOT: LocalLlmSnapshot = parseSnapshotFixture(validSnapshotJson);

// 不可用快照夹具
export const UNAVAILABLE_SNAPSHOT: LocalLlmSnapshot =
  parseSnapshotFixture(unavailableSnapshotJson);

// 空操作
const noop = async (): Promise<void> => undefined;

// 构造门控测试使用的控制器桩
export function createControllerStub(
  overrides: Partial<LocalLlmController> = {},
): LocalLlmController {
  return {
    snapshot: null,
    booting: false,
    failureMessage: null,
    pending: new Set(),
    installableModules: [],
    selectFolder: noop,
    selectFile: noop,
    clearModule: noop,
    scanModels: noop,
    loadInstance: noop,
    unloadInstance: noop,
    installModule: noop,
    refresh: noop,
    dismissFailure: () => undefined,
    ...overrides,
  };
}

// 构造用于筛选与排序断言的可控模型
export function makeModel(overrides: Partial<LocalLlmModelSummary>): LocalLlmModelSummary {
  // 基础模型取自就绪快照的第一个模型
  const base = READY_SNAPSHOT.models[0];
  return {
    ...base,
    capabilities: { ...base.capabilities },
    resources: { ...base.resources },
    ...overrides,
  };
}
