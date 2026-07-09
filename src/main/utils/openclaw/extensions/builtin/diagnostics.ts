import type {
  Extension,
  ExtensionContext,
} from '../types';

/**
 * 诊断扩展
 * 诊断功能通过 nodeServer 实现，扩展仅做注册占位
 */
class DiagnosticsExtension implements Extension {
  readonly id = 'builtin/diagnostics';

  setup(_ctx: ExtensionContext): void {
    // 诊断功能通过 nodeServer 实现，无需额外初始化
  }
}

export function createDiagnosticsExtension(): Extension {
  return new DiagnosticsExtension();
}
