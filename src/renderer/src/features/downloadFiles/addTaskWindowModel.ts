import type { CSSProperties } from 'react';
import type { AddTaskWindowParams } from './components/AddTaskDialog/types';

/** 新建任务窗口标识 */
export const ADD_TASK_WINDOW_ICON = 'downloadAddTask';

/** 新建任务窗口动作 */
export const ADD_TASK_WINDOW_ACTION = 'DOWNLOAD_ADD_TASK';

/** 新建任务窗口自适应初始尺寸 */
export const ADD_TASK_WINDOW_DIM: CSSProperties = {
  width: 'min(680px, calc(100vw - 32px))',
  height: 'min(640px, calc(100vh - 96px))',
  top: 'max(48px, calc((100vh - min(640px, calc(100vh - 96px))) / 2))',
  left: 'max(16px, calc((100vw - min(680px, calc(100vw - 32px))) / 2))',
};

/** 新建任务窗口最小宽度 */
export const ADD_TASK_WINDOW_MIN_WIDTH = '420px';

/** 新建任务窗口最小高度 */
export const ADD_TASK_WINDOW_MIN_HEIGHT = '420px';

/** 新建任务窗口最大宽度 */
export const ADD_TASK_WINDOW_MAX_WIDTH = 'calc(100vw - 32px)';

/** 新建任务窗口最大高度 */
export const ADD_TASK_WINDOW_MAX_HEIGHT = 'calc(100vh - 64px)';

/** 新建任务窗口打开参数 */
export interface AddTaskWindowOpenRequest {
  /** 当前窗口动作 */
  action: string;
  /** 窗口是否已显示 */
  visible: boolean;
  /** 本次打开请求序号 */
  requestId: number;
  /** 业务参数 */
  params: Omit<AddTaskWindowParams, 'requestId'>;
}

/** 新建任务窗口打开动作 */
export interface AddTaskWindowOpenAction {
  /** 动作类型 */
  type: string;
  /** 窗口操作 */
  payload: 'front' | 'resize';
  /** 窗口尺寸 */
  dim?: CSSProperties;
  /** 业务参数 */
  params?: AddTaskWindowParams;
}

/**
 * 判断本次打开是否携带需要重新初始化的数据
 * @param params 业务参数
 * @returns 是否需要重新初始化
 */
export const hasAddTaskWindowPayload = (
  params: Omit<AddTaskWindowParams, 'requestId'>,
): boolean =>
  Boolean(
    params.prefill ||
      params.pendingUrl ||
      (params.pendingTorrents && params.pendingTorrents.length > 0),
  );

/**
 * 构建新建任务窗口打开动作
 * 已显示且无新数据时仅置顶，避免覆盖用户草稿
 * @param request 打开请求
 * @returns 窗口打开动作
 */
export const buildAddTaskWindowOpenAction = (
  request: AddTaskWindowOpenRequest,
): AddTaskWindowOpenAction => {
  if (request.visible && !hasAddTaskWindowPayload(request.params)) {
    return { type: request.action, payload: 'front' };
  }
  return {
    type: request.action,
    payload: 'resize',
    dim: ADD_TASK_WINDOW_DIM,
    params: { ...request.params, requestId: request.requestId },
  };
};
