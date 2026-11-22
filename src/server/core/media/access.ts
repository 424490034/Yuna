import {
  OPERATOR_PRINCIPAL_ID,
  isUnrestrictedPrincipal,
  type Principal,
} from '../../auth/principal';

/** 可判定归属的任务 */
export interface OwnedTask {
  /** 归属身份标识 */
  ownerId: string;
}

/**
 * 解析任务归属身份
 * @param principal 当前身份
 * @returns 归属身份标识
 */
export const resolveMediaOwnerId = (
  principal?: Principal | null,
): string => principal?.id ?? OPERATOR_PRINCIPAL_ID;

/**
 * 判断身份是否可访问任务
 * @param task 任务
 * @param principal 当前身份
 * @returns 是否可访问
 */
export const canAccessMediaTask = (
  task: OwnedTask,
  principal?: Principal | null,
): boolean => {
  if (!principal || isUnrestrictedPrincipal(principal)) {
    return true;
  }
  return task.ownerId === principal.id;
};

/**
 * 过滤身份可访问任务
 * @param tasks 任务列表
 * @param principal 当前身份
 * @returns 可访问任务
 */
export const filterAccessibleMediaTasks = <T extends OwnedTask>(
  tasks: T[],
  principal?: Principal | null,
): T[] => {
  if (!principal || isUnrestrictedPrincipal(principal)) {
    return [...tasks];
  }
  return tasks.filter((task) => canAccessMediaTask(task, principal));
};
