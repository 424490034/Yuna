import cancelCompletionShutdownHandler from './cancel';
import getCompletionShutdownStateHandler from './getState';
import setCompletionShutdownEnabledHandler from './setEnabled';
import { COMPLETION_SHUTDOWN_ROUTES } from './routes';

/**
 * 完成后关机路由处理器
 * 需要在 nodeServer/router/aria2/index.ts 与 consts/router.ts 注册后生效
 */
export const completionShutdownRouter = {
  [COMPLETION_SHUTDOWN_ROUTES.getState]: getCompletionShutdownStateHandler,
  [COMPLETION_SHUTDOWN_ROUTES.setEnabled]:
    setCompletionShutdownEnabledHandler,
  [COMPLETION_SHUTDOWN_ROUTES.cancel]: cancelCompletionShutdownHandler,
};

export { COMPLETION_SHUTDOWN_ROUTES } from './routes';
export type { CompletionShutdownRouteKey } from './routes';
export type { SetCompletionShutdownEnabledRequest } from './setEnabled';
