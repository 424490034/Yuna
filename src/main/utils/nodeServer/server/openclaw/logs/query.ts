import { readFileSync, existsSync } from 'fs';
import { join } from 'path';
import { app } from 'electron';
import type { LogicFuncProps } from '../../../router';

export default async function ({ requestBody }: LogicFuncProps<Record<string, unknown>, unknown>) {
  const tailLines = Number(requestBody.query?.tailLines || 100);

  try {
    // info 获取日志目录
    const logsDir = join(app.getPath('userData'), 'logs');
    const logFile = join(logsDir, 'main.log');

    // info 检查日志文件是否存在
    if (!existsSync(logFile)) {
      return { content: '(日志文件不存在)' };
    }

    // info 读取日志文件
    const content = readFileSync(logFile, 'utf-8');
    const lines = content.split('\n');

    // info 返回最后 N 行
    const tailContent = lines.slice(-tailLines).join('\n');

    return { content: tailContent || '(暂无日志)' };
  } catch (error) {
    return { content: `[读取日志失败: ${String(error)}]` };
  }
}
