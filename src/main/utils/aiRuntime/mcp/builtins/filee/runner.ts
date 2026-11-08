// info Filee CLI 单次调用工具（MCP 同步工具用）
// info 独立于 TaskManager 队列：PDF 合并/拆分/压缩、解压、打包等短任务直接同步执行

import { runCliProcess } from '../../../../filee/cliProcess';

// info 运行 filee-cli 并返回输出（10 分钟兜底超时）
export function runFileeCli(
  cliPath: string,
  args: string[],
): Promise<{ code: number; stdout: string; stderr: string }> {
  return runCliProcess(cliPath, args, { timeoutMs: 10 * 60 * 1000 });
}
