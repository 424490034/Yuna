import { MERGE_CONFIG_TOOL_PATH } from '../../config/config';
import child_process, { spawn } from 'child_process';
import os from 'os';

export function getFfmpegPath() {
  let cmd = 'ffmpeg';
  const env = {
    ...(process as unknown as NodeJS.Process).env,
    PATH: '/usr/local/bin:' + child_process.execSync('echo $PATH').toString(),
  };
  if (os.platform() == 'win32') {
    cmd = MERGE_CONFIG_TOOL_PATH;
  }

  return {
    ffmpegPath: cmd,
    ffmpegEnv: env,
  };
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
