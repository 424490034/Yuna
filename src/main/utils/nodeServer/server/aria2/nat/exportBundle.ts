import type { LogicFuncProps } from '../../../router';
import { aria2Logger } from '../../../../logger';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import type { NatDiagnosticsBundle } from '../../../../aria2/settings/types';

type ExportNatDiagnosticsProps = LogicFuncProps<
  Record<string, never>,
  NatDiagnosticsBundle
>;

/** 导出 NAT 诊断包 */
export default async function exportNatDiagnostics(
  _props: ExportNatDiagnosticsProps,
): Promise<NatDiagnosticsBundle> {
  aria2Logger.info('[Aria2-Server] 导出 NAT 诊断包');
  return Aria2Application.exportNatDiagnostics();
}
