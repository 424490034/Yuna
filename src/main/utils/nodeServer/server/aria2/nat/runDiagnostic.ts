import type { LogicFuncProps } from '../../../router';
import { aria2Logger } from '../../../../logger';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import type { NatDiagnosticsSnapshot } from '../../../../aria2/settings/types';

type RunNatDiagnosticProps = LogicFuncProps<
  Record<string, never>,
  NatDiagnosticsSnapshot
>;

/** 立即执行一次 NAT 诊断 */
export default async function runNatDiagnostic(
  _props: RunNatDiagnosticProps,
): Promise<NatDiagnosticsSnapshot> {
  aria2Logger.info('[Aria2-Server] 执行 NAT 诊断');
  return Aria2Application.runNatDiagnostic();
}
