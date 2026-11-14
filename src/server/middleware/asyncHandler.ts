import type { NextFunction, Request, RequestHandler, Response } from 'express';

/** 异步路由处理器 */
export type AsyncRouteHandler = (
  req: Request,
  res: Response,
  next: NextFunction,
) => Promise<void>;

/**
 * 包装异步处理器，统一交给 Express 错误中间件
 * @param handler 异步处理器
 * @returns Express 处理器
 */
export const asyncHandler = (handler: AsyncRouteHandler): RequestHandler => {
  return (req, res, next): void => {
    void handler(req, res, next).catch(next);
  };
};
