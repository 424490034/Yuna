// info 进程占用检测（Windows 文件锁：运行中的 exe 无法被 mise 清理/替换，os error 5）
// info 升级/卸载前拦截运行中的 CLI 进程，给出可操作的错误提示

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

/**
 * 查询可执行文件的运行中进程 PID 列表
 * - 仅 win32 生效（tasklist 按镜像名过滤）；POSIX 删除运行中文件不受阻，直接返回空数组
 * - 检测自身失败时 fail-open 返回空数组：不阻断业务操作，失败将由 mise 实际执行时暴露
 */
export async function findRunningPids(executableName: string): Promise<number[]> {
  if (process.platform !== 'win32') return [];

  // info tasklist 镜像名参数需要 .exe 后缀（入参为裸工具名时补全）
  const image = executableName.toLowerCase().endsWith('.exe') ? executableName : `${executableName}.exe`;
  try {
    // info /FI 的过滤值含空格需拆成独立参数：Node 在 Windows 上会自动为含空格参数加引号，
    // info 手动内嵌引号会被二次转义导致 tasklist 报"无效参数"
    const { stdout } = await execFileAsync('tasklist', ['/FO', 'CSV', '/NH', '/FI', `IMAGENAME eq ${image}`], {
      timeout: 10_000,
      windowsHide: true,
    });
    // info CSV 行格式："agy.exe","14424","Console","1","123,456 K"；无匹配时输出 INFO 提示（解析不到数字自然为空）
    const pids: number[] = [];
    for (const line of stdout.split(/\r?\n/)) {
      const columns = line.split('","').map((col) => col.replace(/^"|"$/g, ''));
      const image_name = columns[0];
      const pid = Number.parseInt(columns[1] ?? '', 10);
      if (image_name?.toLowerCase() === image && Number.isInteger(pid) && pid > 0) {
        pids.push(pid);
      }
    }
    return pids;
  } catch {
    return [];
  }
}
