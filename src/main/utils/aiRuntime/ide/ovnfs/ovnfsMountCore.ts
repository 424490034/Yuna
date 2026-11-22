/**
 * OVNFS 虚拟挂载状态模型
 *
 * 限制：本模块只记录挂载状态与策略绑定，不执行 FUSE、NFS 或任何原生挂载，
 * 也不创建真实挂载点。真正的挂载能力需由后续适配层接入。
 */
import path from 'node:path';
import { createVirtualMount } from './ovnfsPathCore';
import type { OvnfsPolicy } from './ovnfsPolicyCore';

/** 挂载状态 */
export type OvnfsMountState = 'unmounted' | 'mounted';

/** 挂载状态限制说明 */
export const OVNFS_MOUNT_LIMITATION = '仅维护虚拟挂载状态，不执行 FUSE 或原生挂载。';

/** 状态查询结果 */
export interface OvnfsMountStatus {
  /** 操作是否成功 */
  ok: boolean;
  /** 当前状态 */
  state: OvnfsMountState;
  /** 挂载标识 */
  mountId?: string;
  /** 真实工作区根目录 */
  workspaceRoot?: string;
  /** 虚拟根路径 */
  virtualRoot?: string;
  /** 挂载记录时间 */
  mountedAt?: string;
  /** 操作说明 */
  reason: string;
  /** 固定限制说明 */
  limitation: string;
}

/** 挂载请求 */
export interface OvnfsMountRequest {
  /** 挂载标识 */
  mountId: string;
  /** 真实工作区根目录 */
  workspaceRoot: string;
  /** 虚拟根路径 */
  virtualRoot: string;
  /** 绑定的访问策略 */
  policy: OvnfsPolicy;
}

/** 当前挂载快照，供工作区服务读取挂载详情 */
export interface OvnfsMountSnapshot {
  /** 挂载标识 */
  mountId: string;
  /** 真实工作区根目录 */
  workspaceRoot: string;
  /** 虚拟根路径 */
  virtualRoot: string;
  /** 绑定的访问策略 */
  policy: OvnfsPolicy;
  /** 挂载记录时间 */
  mountedAt: string;
}

/** 挂载状态注册表 */
export interface OvnfsMountRegistry {
  /** 记录一次虚拟挂载 */
  mount(request: OvnfsMountRequest): OvnfsMountStatus;
  /** 解除虚拟挂载 */
  unmount(mountId: string): OvnfsMountStatus;
  /** 查询当前状态 */
  status(): OvnfsMountStatus;
  /** 读取当前挂载快照，未挂载时返回 undefined */
  current(): OvnfsMountSnapshot | undefined;
}

/** 构建未挂载状态 */
function unmountedStatus(reason: string): OvnfsMountStatus {
  return { ok: true, state: 'unmounted', reason, limitation: OVNFS_MOUNT_LIMITATION };
}

/** 由内部记录构建已挂载状态 */
function mountedStatus(record: OvnfsMountSnapshot): OvnfsMountStatus {
  return {
    ok: true,
    state: 'mounted',
    mountId: record.mountId,
    workspaceRoot: record.workspaceRoot,
    virtualRoot: record.virtualRoot,
    mountedAt: record.mountedAt,
    reason: '虚拟挂载状态已记录',
    limitation: OVNFS_MOUNT_LIMITATION,
  };
}

/**
 * 创建虚拟挂载状态注册表
 *
 * @returns 状态注册表
 */
export function createOvnfsMountRegistry(): OvnfsMountRegistry {
  let current: OvnfsMountSnapshot | undefined;

  return {
    /**
     * 记录一次虚拟挂载
     *
     * @param request 挂载请求
     * @returns 挂载结果状态
     */
    mount(request: OvnfsMountRequest): OvnfsMountStatus {
      const mountId = request.mountId.trim();
      if (!mountId) {
        return { ok: false, state: current ? 'mounted' : 'unmounted', reason: '挂载标识不能为空', limitation: OVNFS_MOUNT_LIMITATION };
      }
      if (current) {
        return { ok: false, state: 'mounted', mountId: current.mountId, reason: '已存在挂载，请先卸载', limitation: OVNFS_MOUNT_LIMITATION };
      }
      if (!path.isAbsolute(request.workspaceRoot.trim())) {
        return { ok: false, state: 'unmounted', reason: '工作区根目录必须是绝对路径', limitation: OVNFS_MOUNT_LIMITATION };
      }
      let virtualRoot: string;
      try {
        virtualRoot = createVirtualMount({
          workspaceRoot: request.workspaceRoot,
          virtualRoot: request.virtualRoot,
        }).virtualRoot;
      } catch (error) {
        return {
          ok: false,
          state: 'unmounted',
          reason: error instanceof Error ? error.message : '虚拟根目录非法',
          limitation: OVNFS_MOUNT_LIMITATION,
        };
      }
      current = {
        mountId,
        workspaceRoot: path.resolve(request.workspaceRoot),
        virtualRoot,
        policy: request.policy,
        mountedAt: new Date().toISOString(),
      };
      return mountedStatus(current);
    },

    /**
     * 解除虚拟挂载
     *
     * @param mountId 挂载标识
     * @returns 卸载结果状态
     */
    unmount(mountId: string): OvnfsMountStatus {
      if (!current) {
        return { ok: false, state: 'unmounted', reason: '当前没有挂载', limitation: OVNFS_MOUNT_LIMITATION };
      }
      if (current.mountId !== mountId.trim()) {
        return { ok: false, state: 'mounted', mountId: current.mountId, reason: '挂载标识不匹配', limitation: OVNFS_MOUNT_LIMITATION };
      }
      current = undefined;
      return unmountedStatus('虚拟挂载状态已清除');
    },

    /**
     * 查询当前状态
     *
     * @returns 当前挂载状态
     */
    status(): OvnfsMountStatus {
      return current ? mountedStatus(current) : unmountedStatus('当前没有挂载');
    },

    /**
     * 读取当前挂载快照
     *
     * @returns 当前挂载快照，未挂载时返回 undefined
     */
    current(): OvnfsMountSnapshot | undefined {
      return current;
    },
  };
}
