/**
 * IDE 主动退出状态标记（跨模块共享）
 * 独立模块承载：main.ts 与 asyncWindow/manage.ts 均需读写，
 * 且 yunaAppWindow 静态依赖 main.ts，放窗口工厂内会形成循环依赖
 */

/** IDE 菜单"退出"进行中（quit 关闭全部 IDE 窗口时置位，短暂生命周期） */
let yunaQuitInProgress = false;

/** 标记 IDE 主动退出开始（quit 关闭窗口前调用） */
export const markYunaQuitInProgress = (): void => {
  yunaQuitInProgress = true;
};

/** 清除 IDE 主动退出标记（window-all-closed 消费后或主窗口仍存活时调用） */
export const clearYunaQuitInProgress = (): void => {
  yunaQuitInProgress = false;
};

/** 查询 IDE 主动退出标记是否置位 */
export const isYunaQuitInProgress = (): boolean => yunaQuitInProgress;
