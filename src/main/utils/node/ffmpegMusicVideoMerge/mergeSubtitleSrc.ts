import ffmpeg from 'fluent-ffmpeg';
import path from 'path';
import { winNotification } from '../../ElectronNotification';
import { isExistFolder } from '../utils';
import { getFfmpegPath } from '../ffmpeg';
import { spawn } from 'child_process';

const { ffmpegPath } = getFfmpegPath();

interface SubtitleOptions {
  videoSrc: string;
  subtitleSrc: string;
  outputSrc: string;
  isHard?: boolean; // 默认为 false
  onProgress?: (percent: string, step: number) => void; // step 0 合成视频 step 1 合成字幕
  onOk?: (outputSrc: string) => void;
  onError?: (err: unknown) => void;
  logger?: {
    info: <T>(...param: T[]) => void;
  };
}

/**
 * 将 Windows 路径转换为 FFmpeg 可接受的格式：
 * 1. 替换反斜杠为正斜杠
 * 2. 驱动器字母后的冒号转换为转义的冒号 (如 D: -> D\:)
 */
function convertPathForFfmpeg(path: string) {
  // 替换反斜杠为正斜杠
  let converted = path.replace(/\\/g, '/');
  // 将驱动器冒号转换为转义冒号（仅替换路径开始处的 "D:" 这种形式）
  converted = converted.replace(/^([A-Za-z]):/, '$1\\:');
  return converted;
}

export function mergeSubtitle({
  videoSrc,
  subtitleSrc,
  outputSrc,
  isHard = false,
  onProgress,
  onOk,
  onError,
  logger,
}: SubtitleOptions) {
  const subtitleExt = path.extname(subtitleSrc).toLowerCase();
  const isAss = subtitleExt === '.ass';
  const isSrt = subtitleExt === '.srt';

  if (!isAss && !isSrt) {
    winNotification({
      title: '文件检查失败',
      body: '字幕格式不支持',
    });
    return;
  }

  const command = ffmpeg(videoSrc);

  if (isHard) {
    // 构造参数数组
    const args = [
      '-i',
      videoSrc,
      '-y',
      '-vf',
      `${isAss ? 'ass' : 'subtitles'}='${convertPathForFfmpeg(subtitleSrc)}'`,
      outputSrc,
    ];

    // 调用 ffmpeg.exe
    const ffmpegProcess = spawn(ffmpegPath, args);

    // 监听标准输出
    ffmpegProcess.stdout.on('data', (data) => {
      logger?.info(`stdout: ${data.toString()}   1`);
    });

    // 监听错误输出
    ffmpegProcess.stderr.on('data', (data) => {
      logger?.info(`stderr: ${data.toString()}`);
    });

    // 监听进程退出
    ffmpegProcess.on('close', (code) => {
      logger?.info(`stdout: ${code}`);
      if ('0' === `${code}`) {
        onOk?.(outputSrc);
      } else {
        onError?.(`stdout: ${code}`);
      }
    });
  } else {
    // 软字幕处理
    command.input(subtitleSrc).outputOptions(
      '-map',
      '0', // 映射原始视频流
      // info 移除原有软字幕
      // '-map', '0:v',        // 仅映射视频流
      // '-map', '0:a',        // 仅映射音频流

      '-map',
      '1', // 映射字幕流
      '-c:v',
      'copy', // 视频流复制
      '-c:a',
      'copy', // 音频流复制
      '-c:s',
      'mov_text', // 字幕编码
      '-metadata:s:s:0',
      'language=chi', // 元数据
    );

    command.on('progress', (progress) => {
      onProgress?.(progress.timemark, 1);
    });

    // 完成处理
    command.on('end', async () => {
      try {
        await isExistFolder(videoSrc);
        onOk?.(outputSrc);
      } catch (e) {
        onError?.(e);
      }
    });
    command.on('start', (data) => {
      logger?.info(data);
    });
    // 错误处理
    command.on('error', (err) => {
      onError?.(err);
    });
    command.output(outputSrc).run();
  }
}
