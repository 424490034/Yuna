/**
 * 仓库扫描路由
 * 扫描本地Agent定义仓库
 */
import { NodeIPCServerUrl } from '../../../consts/router';
import type { LogicFuncProps } from '../../index';
import fs from 'fs';
import { validatePath } from '../../../utils/repoScanner/pathValidator';
import { scanMarkdownFiles } from '../../../utils/repoScanner/scanner';
import { detectAdapter } from '../../../utils/repoScanner/adapters';
import type { ParsedAgentDefinition } from '../../../utils/repoScanner/types';

/* 仓库扫描路由处理 */
export const groupChatRepoRoutes = {
  /* 扫描本地仓库 */
  [NodeIPCServerUrl.OpenClawGroupChatRepoScan]: async ({ requestBody }: LogicFuncProps<{
    /* 本地文件夹路径 */
    folderPath: string;
    /* 是否递归扫描子目录 */
    recursive?: boolean;
    /* 最大扫描深度 */
    maxDepth?: number;
  }, unknown>) => {
    const { folderPath, recursive = true, maxDepth = 3 } = requestBody.body;

    /* Step 0: folderPath类型与空值校验 */
    if (typeof folderPath !== 'string' || !folderPath || folderPath.trim() === '') {
      return { success: false, data: null, error: { code: 'PATH_REQUIRED', message: '文件夹路径不能为空' } };
    }

    /* recursive参数布尔化（防止非布尔值如字符串"false"被当作true） */
    const sanitizedRecursive = Boolean(recursive);

    /* maxDepth上界校验（限制最大深度为5，防止扫描过深） */
    const sanitizedMaxDepth = Math.min(Math.max(1, maxDepth), 5);

    /* Step 1: 路径安全校验（防止路径遍历攻击） */
    const pathValidation = validatePath(folderPath);
    if (!pathValidation.safe) {
      return { success: false, data: null, error: { code: 'PATH_UNSAFE', message: pathValidation.reason } };
    }

    /* Step 2: 校验路径存在 */
    try {
      const stat = await fs.promises.stat(folderPath);
      if (!stat.isDirectory()) {
        return { success: false, data: null, error: { code: 'PATH_NOT_DIRECTORY', message: '路径不是目录' } };
      }
    } catch {
      return { success: false, data: null, error: { code: 'PATH_NOT_FOUND', message: '路径不存在' } };
    }

    /* Step 3: 递归扫描.md文件 */
    let files;
    try {
      files = await scanMarkdownFiles(folderPath, sanitizedRecursive, sanitizedMaxDepth);
    } catch (err) {
      return { success: false, data: null, error: { code: 'SCAN_FAILED', message: String(err) } };
    }

    if (files.length === 0) {
      return { success: false, data: null, error: { code: 'NO_MD_FILES', message: '未发现Markdown文件' } };
    }

    /* 文件数达到上限时在failures中追加提示 */
    const isLimitReached = files.length >= 100;
    const limitWarning = isLimitReached
      ? [{ filePath: '', reason: '扫描文件数已达上限(100)，可能存在未扫描的文件，请缩小扫描范围' }]
      : [];

    /* Step 4: 适配器链自动匹配（按优先级排序，first-match-wins） */
    const adapter = detectAdapter(files);
    const agentFiles = adapter.filterAgentFiles(files);

    /* Step 5: 逐文件读取+解析（异步，跳过超1MB文件） */
    const agents: ParsedAgentDefinition[] = [];
    const failures: Array<{ filePath: string; reason: string }> = [];
    for (const file of agentFiles) {
      if (file.fileSize > 1024 * 1024) {
        failures.push({ filePath: file.relativePath, reason: '文件超过1MB，已跳过' });
        continue;
      }
      try {
        const content = await fs.promises.readFile(file.filePath, 'utf-8');
        const parsed = adapter.parse(file, content);
        if (parsed) {
          agents.push(parsed);
        } else {
          failures.push({ filePath: file.relativePath, reason: '无法解析为Agent定义' });
        }
      } catch (err) {
        failures.push({ filePath: file.relativePath, reason: String(err) });
      }
    }

    return {
      success: true,
      data: { agents, failures: [...failures, ...limitWarning], detectedAdapter: adapter.name },
      error: null,
    };
  },
};
