import type { OwnershipRegistry } from '../../auth/ownership';
import type { Principal } from '../../auth/principal';
import { HttpError } from '../../core/errors';
import type { NasFilesLike, NasIdentity, NasTaskOutputReport } from './types';

/**
 * NAS 任务访问校验
 * 归属判定复用 Headless 既有 ownership 语义，路径校验叠加 NAS 文件权限
 */
export class NasTaskAccess {
  constructor(
    private readonly files: NasFilesLike,
    private readonly ownership: OwnershipRegistry,
  ) {}

  /**
   * 判断身份是否可访问任务
   * @param principal 请求主体
   * @param gid 任务 GID
   * @returns 是否可访问
   */
  canAccess(principal: Principal, gid: string): boolean {
    return this.ownership.canAccess(principal, gid);
  }

  /**
   * 断言身份可访问任务
   * @param principal 请求主体
   * @param gid 任务 GID
   */
  assertAccess(principal: Principal, gid: string): void {
    if (!this.canAccess(principal, gid)) {
      throw new HttpError(403, 'PERMISSION_DENIED', '无权访问该任务');
    }
  }

  /**
   * 校验任务输出文件的平台权限
   * @param identity NAS 身份
   * @param principal 请求主体
   * @param task 任务路径
   * @param permission 权限
   * @returns 校验结果
   */
  async authorizeOutputs(
    identity: NasIdentity,
    principal: Principal,
    task: { gid: string; dir: string; files: string[] },
    permission: 'readable' | 'deletable' = 'readable',
  ): Promise<NasTaskOutputReport> {
    this.assertAccess(principal, task.gid);
    return this.files.authorizeTaskOutputs(identity, task, permission);
  }
}
