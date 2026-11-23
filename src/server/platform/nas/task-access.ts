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
    permission: 'readable' | 'writable' | 'deletable' = 'readable',
  ): Promise<NasTaskOutputReport> {
    this.assertAccess(principal, task.gid);
    return this.files.authorizeTaskOutputs(identity, task, permission);
  }

  /**
   * 校验 BT 文件选择路径
   * @param identity NAS 身份
   * @param principal 请求主体
   * @param task 任务信息
   * @param indexes 选中的文件序号
   * @returns 校验结果
   */
  async authorizeSelection(
    identity: NasIdentity,
    principal: Principal,
    task: {
      gid: string;
      dir: string;
      files: Array<{ index: number; path: string }>;
    },
    indexes: number[],
  ): Promise<NasTaskOutputReport> {
    this.assertAccess(principal, task.gid);
    const selected = task.files.filter((file) =>
      indexes.includes(file.index),
    );
    const files = (selected.length > 0 ? selected : task.files).map(
      (file) => file.path,
    );
    return this.files.authorizeTaskOutputs(
      identity,
      { gid: task.gid, dir: task.dir, files },
      'writable',
    );
  }

  /**
   * 校验任务归属与单个输出文件的读取权限
   * @param identity NAS 身份
   * @param principal 请求主体
   * @param task 任务信息
   * @param filePath 目标文件路径
   * @returns 归一化文件路径
   */
  async authorizeFileRead(
    identity: NasIdentity,
    principal: Principal,
    task: { gid: string; dir: string; files: string[] },
    filePath: string,
  ): Promise<string> {
    this.assertAccess(principal, task.gid);
    return this.files.authorizeExisting(identity, filePath, 'readable');
  }

  /**
   * 校验并准备存储操作目标目录
   * @param identity NAS 身份
   * @param candidate 目标目录
   * @returns 归一化目录
   */
  async prepareTarget(
    identity: NasIdentity,
    candidate: string,
  ): Promise<string> {
    return this.files.prepareDirectory(identity, candidate);
  }
}
