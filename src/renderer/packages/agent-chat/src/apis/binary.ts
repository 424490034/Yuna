// info 二进制工具管理与偏好 API hooks（nodeServer POST 通道）
// info 覆盖 binary 路由族：偏好 query/edit/reset + 自定义工具增删 + 工具事实快照 + 依赖者
import { useRequest } from '../vendor/renderer/packages/ide/src/hooks/useRequest';
import { NodeIPCServerUrl } from '../vendor/renderer/packages/ide/src/consts/request';
import type { BinaryApplication, CustomToolDefinition } from '../vendor/shared/types/binary';
import type { CodeCliToolState } from '../vendor/shared/types/codeCli';

// info 二进制偏好数据（形状与后端 BinaryPreferenceStore 响应一致；字段来自 shared 契约，渲染层不引主进程实现）
export interface BinaryPreferenceData {
  customTools: CustomToolDefinition[];
  toolStates: Record<string, CodeCliToolState>;
}

// info 全量工具应用事实快照（形状与后端 BinaryManager.getToolSnapshots 响应一致）
export type BinaryToolSnapshots = Record<
  string,
  { fact: BinaryApplication; version?: string; latestVersion?: string }
>;

/** 查询二进制偏好数据（customTools/toolStates，含后端幂等迁移触发） */
export const useBinaryPreferenceQuery = () =>
  useRequest<{ data: BinaryPreferenceData }>(
    {
      url: NodeIPCServerUrl.BinaryPreferenceQuery,
      method: 'post',
    },
    { manual: false },
  );

/** patch 编辑二进制偏好数据 */
export const useBinaryPreferenceEdit = () =>
  useRequest<{ data: { ok: boolean } }, Partial<BinaryPreferenceData>>(
    {
      url: NodeIPCServerUrl.BinaryPreferenceEdit,
      method: 'post',
    },
    { manual: true },
  );

/** 重置二进制偏好数据 */
export const useBinaryPreferenceReset = () =>
  useRequest<{ data: { ok: boolean } }>(
    {
      url: NodeIPCServerUrl.BinaryPreferenceReset,
      method: 'post',
    },
    { manual: true },
  );

/** 添加自定义工具（后端 BinaryManager 同域校验：preset 冲突 → 语法 → 重名） */
export const useCustomToolAdd = () =>
  useRequest<{ data: { ok: boolean; message?: string } }, CustomToolDefinition>(
    {
      url: NodeIPCServerUrl.BinaryCustomToolAdd,
      method: 'post',
    },
    { manual: true },
  );

/** 删除自定义工具（按名称） */
export const useCustomToolRemove = () =>
  useRequest<{ data: { ok: boolean; message?: string } }, { name: string }>(
    {
      url: NodeIPCServerUrl.BinaryCustomToolRemove,
      method: 'post',
    },
    { manual: true },
  );

/** 查询全量工具应用事实快照（供调用方按需轮询） */
export const useToolSnapshots = () =>
  useRequest<{ data: BinaryToolSnapshots }>(
    {
      url: NodeIPCServerUrl.BinaryToolSnapshots,
      method: 'post',
    },
    { manual: true },
  );

/** 查询工具运行时依赖者（卸载阻断预展示） */
export const useToolDependents = () =>
  useRequest<{ data: { dependents: string[] } }, { name: string }>(
    {
      url: NodeIPCServerUrl.BinaryToolDependents,
      method: 'post',
    },
    { manual: true },
  );
