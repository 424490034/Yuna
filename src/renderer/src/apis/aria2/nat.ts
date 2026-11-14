import { NodeIPCServerUrl } from '../../consts/request';
import { useRequest } from '../../hooks/useRequest';
import type { NatCapabilities } from '../../../../main/utils/aria2/settings/types';
import type { NatDiagnosticsSnapshot } from '../../../../main/utils/aria2/settings/types';
import type { NatDiagnosticsBundle } from '../../../../main/utils/aria2/settings/types';
import type { Aria2SettingsDomains } from '../../../../main/utils/aria2/settings/types';

export type {
  NatCapabilities,
  NatDiagnosticsSnapshot,
  NatDiagnosticsBundle,
  Aria2SettingsDomains,
};

/** 读取 NAT 能力标记 */
export const useGetNatCapabilities = (manual = false) =>
  useRequest<NatCapabilities, null>(
    {
      url: NodeIPCServerUrl.Aria2GetNatCapabilities,
      method: 'post',
    },
    { manual },
  );

/** 执行 NAT 诊断 */
export const useRunNatDiagnostic = () =>
  useRequest<NatDiagnosticsSnapshot, null>(
    {
      url: NodeIPCServerUrl.Aria2RunNatDiagnostic,
      method: 'post',
      data: null,
    },
    { manual: true },
  );

/** 读取 NAT 诊断状态 */
export const useGetNatDiagnostics = (manual = true) =>
  useRequest<NatDiagnosticsSnapshot, null>(
    {
      url: NodeIPCServerUrl.Aria2GetNatDiagnostics,
      method: 'post',
    },
    { manual },
  );

/** 导出 NAT 诊断包 */
export const useExportNatDiagnostics = () =>
  useRequest<NatDiagnosticsBundle, null>(
    {
      url: NodeIPCServerUrl.Aria2ExportNatDiagnostics,
      method: 'post',
      data: null,
    },
    { manual: true },
  );

/** 启用 NAT 端口映射 */
export const useEnableNat = () =>
  useRequest<Aria2SettingsDomains, null>(
    {
      url: NodeIPCServerUrl.Aria2EnableNat,
      method: 'post',
      data: null,
    },
    { manual: true },
  );

/** 禁用 NAT 端口映射 */
export const useDisableNat = () =>
  useRequest<Aria2SettingsDomains, null>(
    {
      url: NodeIPCServerUrl.Aria2DisableNat,
      method: 'post',
      data: null,
    },
    { manual: true },
  );
