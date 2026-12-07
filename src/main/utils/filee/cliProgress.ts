// info Filee CLI 输出进度解析
// info 从增量 stdout/stderr 中统计已产生 ok/fail 行的源文件数，供任务进度实时回填

import path from 'node:path'

// info 是否为结果行（ok/fail 前缀）
function isResultLine(line: string): boolean {
  return line.startsWith('ok') || line.startsWith('fail')
}

/**
 * 统计已完成转换的源文件数
 * @param sources 源文件列表
 * @param stdout 当前累计标准输出
 * @param stderr 当前累计标准错误
 * @returns 已产生结果行的源文件数
 */
export function countCompletedSources(
  sources: string[],
  stdout: string,
  stderr: string,
): number {
  const lines = `${stdout}\n${stderr}`
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .filter(isResultLine)
  if (lines.length === 0) return 0
  let completed = 0
  for (const source of sources) {
    const base = path.basename(source)
    if (lines.some((line) => line.includes(base))) {
      completed += 1
    }
  }
  return completed
}
