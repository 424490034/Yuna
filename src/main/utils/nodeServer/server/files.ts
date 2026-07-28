import { Request, Response } from 'express';
import { shell } from 'electron';
import { listOpenHandlers, openFileWith } from './attachment-open-with';

/**
 * 列出附件的可用打开方式。
 */
export async function handleListAttachmentOpenHandlers(req: Request, res: Response): Promise<void> {
  const { filePath } = req.body;
  const handlers = await listOpenHandlers(filePath);
  res.json({ success: true, data: handlers });
}

/**
 * 使用指定 handler 打开附件。
 */
export async function handleOpenAttachmentWith(req: Request, res: Response): Promise<void> {
  const { filePath, handlerId } = req.body;
  const result = await openFileWith(filePath, handlerId);
  res.json({ success: result });
}

/**
 * 列出工作区文件的可用打开方式。
 */
export async function handleListWorkspaceOpenHandlers(req: Request, res: Response): Promise<void> {
  const { filePath } = req.body;
  const handlers = await listOpenHandlers(filePath);
  res.json({ success: true, data: handlers });
}

/**
 * 使用指定 handler 打开工作区文件。
 */
export async function handleOpenWorkspaceWith(req: Request, res: Response): Promise<void> {
  const { filePath, handlerId } = req.body;
  const result = await openFileWith(filePath, handlerId);
  res.json({ success: result });
}

/**
 * 在文件管理器中显示工作区文件。
 */
export async function handleRevealWorkspaceFile(req: Request, res: Response): Promise<void> {
  const { filePath } = req.body;
  shell.showItemInFolder(filePath);
  res.json({ success: true });
}

/**
 * 在文件管理器中显示附件。
 */
export async function handleRevealAttachment(req: Request, res: Response): Promise<void> {
  const { filePath } = req.body;
  shell.showItemInFolder(filePath);
  res.json({ success: true });
}