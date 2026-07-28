import { Request, Response } from 'express';

/**
 * 获取工作区标签设置。
 * 当前为简化实现，返回空对象。后续接入实际配置存储。
 */
export async function handleGetWorkspaceLabels(_req: Request, res: Response): Promise<void> {
  // TODO: 从配置文件或数据库读取 workspaceLabels
  res.json({ success: true, data: {} });
}

/**
 * 设置指定工作区的标签。
 */
export async function handleSetWorkspaceLabel(req: Request, res: Response): Promise<void> {
  const { workspacePath, label } = req.body;
  // TODO: 持久化 workspaceLabels
  // 当前为简化实现，仅返回成功
  res.json({ success: true, workspacePath, label });
}