/**
 * OVNFS 工作区服务核心
 *
 * 职责：组合挂载注册表、虚拟路径映射、访问策略与有界遍历，
 * 对外提供挂载管理、路径解析、列表与真实文件读写。
 */
import { createOvnfsMountRegistry } from './ovnfsMountCore';
import {
  enforceWorkspacePolicy,
  resolveWorkspaceTarget,
} from './ovnfsWorkspaceServiceAccess';
import {
  listWorkspace,
  readWorkspaceText,
  writeWorkspaceText,
} from './ovnfsWorkspaceServiceIo';
import type {
  OvnfsWorkspaceListInput,
  OvnfsWorkspaceListOutcome,
  OvnfsWorkspaceReadInput,
  OvnfsWorkspaceReadOutcome,
  OvnfsWorkspaceResolveResult,
  OvnfsWorkspaceService,
  OvnfsWorkspaceServiceOptions,
  OvnfsWorkspaceWriteInput,
  OvnfsWorkspaceWriteOutcome,
} from './ovnfsWorkspaceServiceTypes';

export type {
  OvnfsWorkspaceErrorCode,
  OvnfsWorkspaceFailure,
  OvnfsWorkspaceListInput,
  OvnfsWorkspaceListOutcome,
  OvnfsWorkspaceListResult,
  OvnfsWorkspaceReadInput,
  OvnfsWorkspaceReadOutcome,
  OvnfsWorkspaceReadResult,
  OvnfsWorkspaceResolved,
  OvnfsWorkspaceResolveResult,
  OvnfsWorkspaceService,
  OvnfsWorkspaceServiceOptions,
  OvnfsWorkspaceWriteInput,
  OvnfsWorkspaceWriteOutcome,
  OvnfsWorkspaceWriteResult,
} from './ovnfsWorkspaceServiceTypes';

/**
 * 创建 OVNFS 工作区服务
 *
 * 服务始终绑定一个挂载注册表；未挂载、未启用或策略拒绝都会
 * 返回明确失败，不触发任何文件系统写入。
 *
 * @param options 服务选项
 * @returns 工作区服务
 */
export function createOvnfsWorkspaceService(
  options: OvnfsWorkspaceServiceOptions = {},
): OvnfsWorkspaceService {
  const registry = options.registry ?? createOvnfsMountRegistry();

  return {
    /**
     * 记录虚拟挂载
     *
     * @param request 挂载请求
     * @returns 挂载状态
     */
    mount(request) {
      return registry.mount(request);
    },

    /**
     * 解除虚拟挂载
     *
     * @param mountId 挂载标识
     * @returns 卸载状态
     */
    unmount(mountId) {
      return registry.unmount(mountId);
    },

    /**
     * 查询挂载状态
     *
     * @returns 当前挂载状态
     */
    status() {
      return registry.status();
    },

    /**
     * 解析并校验虚拟路径
     *
     * @param virtualPath 目标虚拟路径
     * @returns 解析结果或失败
     */
    async resolve(virtualPath: string): Promise<OvnfsWorkspaceResolveResult> {
      const target = await resolveWorkspaceTarget({ registry, virtualPath });
      if (!target.ok) return target.failure;
      const denied = enforceWorkspacePolicy({
        context: target.context,
        resolved: target.resolved,
        access: 'read',
      });
      return denied ?? target.resolved;
    },

    /**
     * 有界列出目录
     *
     * @param input 列表请求
     * @returns 列表结果或失败
     */
    async list(input: OvnfsWorkspaceListInput = {}): Promise<OvnfsWorkspaceListOutcome> {
      return listWorkspace({ registry, request: input });
    },

    /**
     * 读取文本文件
     *
     * @param input 读取请求
     * @returns 读取结果或失败
     */
    async readText(input: OvnfsWorkspaceReadInput): Promise<OvnfsWorkspaceReadOutcome> {
      return readWorkspaceText({ registry, request: input });
    },

    /**
     * 写入文本文件
     *
     * @param input 写入请求
     * @returns 写入结果或失败
     */
    async writeText(input: OvnfsWorkspaceWriteInput): Promise<OvnfsWorkspaceWriteOutcome> {
      return writeWorkspaceText({ registry, request: input });
    },
  };
}
