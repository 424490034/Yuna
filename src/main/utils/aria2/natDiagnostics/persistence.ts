import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { dirname } from 'node:path';
import type { NatDiagnosticResult } from '../settings/types';

/** NAT 诊断持久化版本 */
export const NAT_DIAGNOSTICS_STORE_VERSION = 1;

/** NAT 诊断持久化状态 */
export interface NatDiagnosticsPersistedState {
  /** 存储版本 */
  version: number;
  /** 最近运行时间 */
  lastRunAt: number;
  /** 下次计划时间 */
  nextRunAt: number;
  /** 最近错误 */
  lastError: string;
  /** 最近诊断结果 */
  lastDiagnostic: NatDiagnosticResult | null;
  /** 诊断历史 */
  history: NatDiagnosticResult[];
}

/** 判断是否为诊断结果 */
const isDiagnosticResult = (
  value: unknown,
): value is NatDiagnosticResult => {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const result = value as Partial<NatDiagnosticResult>;
  return (
    typeof result.runAt === 'number' &&
    typeof result.elapsedMs === 'number' &&
    typeof result.natType === 'string' &&
    typeof result.externalIp === 'string' &&
    typeof result.healthScore === 'string' &&
    Array.isArray(result.errors)
  );
};

/** 创建空状态 */
const createEmptyState = (): NatDiagnosticsPersistedState => ({
  version: NAT_DIAGNOSTICS_STORE_VERSION,
  lastRunAt: 0,
  nextRunAt: 0,
  lastError: '',
  lastDiagnostic: null,
  history: [],
});

/** NAT 诊断持久化存储 */
export class NatDiagnosticsStore {
  constructor(private readonly filePath: string) {}

  /** 读取持久化状态 */
  load(): NatDiagnosticsPersistedState {
    try {
      const raw = readFileSync(this.filePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<NatDiagnosticsPersistedState>;
      return {
        version: NAT_DIAGNOSTICS_STORE_VERSION,
        lastRunAt:
          typeof parsed.lastRunAt === 'number' ? parsed.lastRunAt : 0,
        nextRunAt:
          typeof parsed.nextRunAt === 'number' ? parsed.nextRunAt : 0,
        lastError:
          typeof parsed.lastError === 'string' ? parsed.lastError : '',
        lastDiagnostic: isDiagnosticResult(parsed.lastDiagnostic)
          ? parsed.lastDiagnostic
          : null,
        history: Array.isArray(parsed.history)
          ? parsed.history.filter(isDiagnosticResult)
          : [],
      };
    } catch {
      return createEmptyState();
    }
  }

  /** 写入持久化状态 */
  save(state: NatDiagnosticsPersistedState): void {
    const directory = dirname(this.filePath);
    if (!existsSync(directory)) {
      mkdirSync(directory, { recursive: true });
    }
    const temporaryPath = `${this.filePath}.tmp`;
    writeFileSync(
      temporaryPath,
      JSON.stringify(
        { ...state, version: NAT_DIAGNOSTICS_STORE_VERSION },
        null,
        2,
      ),
      { encoding: 'utf8', mode: 0o600 },
    );
    renameSync(temporaryPath, this.filePath);
  }
}
