import type { LogicFuncProps } from '../../../router';
import { aria2Logger } from '../../../../logger';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import type { NatDiagnosticsSnapshot } from '../../../../aria2/settings/types';

type GetNatDiagnosticsProps = LogicFuncProps<
  Record<string, never>,
  NatDiagnosticsSnapshot
>;

/** 读取 NAT 诊断状态与历史 */
export default async function getNatDiagnostics(
  _props: GetNatDiagnosticsProps,
): Promise<NatDiagnosticsSnapshot> {
  aria2Logger.info('[Aria2-Server] 读取 NAT 诊断状态');
  return Aria2Application.getNatDiagnostics();
}
