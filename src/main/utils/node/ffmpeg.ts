import { spawn } from 'child_process';
import { resolveFfmpegRuntime, getFfprobeBinaryPath } from './ffmpegResolver';

/**
 * 取 ffmpeg/ffprobe 运行路径与环境。
 * info 统一交给 ffmpegResolver：环境变量 → Filee 转换内核 → 历史内置 → 系统 PATH → 常见目录；
 * info 修复旧实现 Windows 下 execSync('echo $PATH') 产出字面量 `$PATH` 的坏 PATH 问题。
 */
export function getFfmpegPath() {
  const runtime = resolveFfmpegRuntime();
  const env = { ...process.env };
  if (process.platform !== 'win32') {
    // info 非 Windows 保留 /usr/local/bin 优先（与历史行为一致），Windows 直接使用系统 PATH
    env.PATH = `/usr/local/bin:${env.PATH ?? ''}`;
  }
  return {
    ffmpegPath: runtime.ffmpegPath ?? 'ffmpeg',
    ffprobePath: runtime.ffprobePath ?? 'ffprobe',
    ffmpegEnv: env,
    available: runtime.available,
  };
}

/** 取 ffprobe 可执行路径（未安装时回落裸命令名，交由系统 PATH 解析） */
export function getFfprobePath(): string {
  return getFfprobeBinaryPath();
}

// info 调用demo
//   ffmpegOrderRun({
//     order: 'ffmpeg -v',
//     onChange(data) {
//       const version = data.toString().trim();
//       console.log('data', version);
//     },
//     onError(error) {
//       console.log('error', error);
//     },
//   });

type ffmpegOrderRunProps = {
  order: string;
  onOk?: () => void;
  onChange: (data: string) => void;
  onError?: (err?: string) => void;
};

export function ffmpegOrderRun({
  order,
  onOk,
  onError,
  onChange,
}: ffmpegOrderRunProps) {
  const { ffmpegEnv, ffmpegPath } = getFfmpegPath();

  const ffmpegCmd = spawn(ffmpegPath, order.split(' '), {
    env: ffmpegEnv,
  });

  ffmpegCmd.stdout.on('data', (data: string) => {
    onChange(data);
  });

  ffmpegCmd.stderr.on('data', (data: string) => {
    onChange(data);
  });
  ffmpegCmd.on('error', (data: string) => {
    onError?.(data.toString());
  });
  ffmpegCmd.on('close', () => {
    onOk?.();
  });

  return ffmpegCmd;
}
