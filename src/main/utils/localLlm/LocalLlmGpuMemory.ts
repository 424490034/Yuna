/**
 * 通过 nvidia-smi 采样当前 GPU 总已用显存（字节）。
 */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

// 异步命令执行
const execFileAsync = promisify(execFile);

// 采样所有 GPU 的已用显存之和；没有 nvidia-smi 或读取失败时返回 null
export async function sampleGpuUsedMemoryBytes(): Promise<number | null> {
  try {
    const { stdout } = await execFileAsync(
      'nvidia-smi',
      ['--query-gpu=memory.used', '--format=csv,noheader,nounits'],
      { windowsHide: true, timeout: 5000 },
    );
    const values = stdout
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => Number(line));
    if (values.length === 0 || values.some((value) => !Number.isFinite(value))) {
      return null;
    }
    return Math.round(values.reduce((sum, value) => sum + value, 0) * 1024 * 1024);
  } catch {
    return null;
  }
}
