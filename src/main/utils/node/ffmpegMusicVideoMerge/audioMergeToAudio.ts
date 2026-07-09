// info 多音频 合成 函数
import ffmpeg from 'fluent-ffmpeg';
import { getFileName } from '../utils';
import { dynamicLogCreate } from '../../logger';

export interface AudioMergeProps {
  backgroundAudio: {
    path: string;
    volume?: number; // 0-1 默认1
  };
  foregroundAudios: {
    path: string;
    insertTime: number; // 插入时间（秒）
  }[];
  outputPath: string;
  onProgress?: (percent: number) => void;
  onComplete?: (outputPath: string) => void;
  onError?: (error: Error) => void;
}

export async function mergeAudios({
  backgroundAudio,
  foregroundAudios,
  outputPath,
  onProgress,
  onComplete,
  onError,
}: AudioMergeProps) {
  const fileName = getFileName(outputPath);
  const logger = dynamicLogCreate(`${fileName}_AudioLoop`);

  try {
    // 获取背景音频时长
    const bgDuration = await getAudioDuration(backgroundAudio.path);

    // 获取所有前景音频信息
    const fgAudioInfo = await Promise.all(
      foregroundAudios.map(async (audio) => ({
        ...audio,
        duration: await getAudioDuration(audio.path),
      })),
    );

    // 检测插入时间冲突
    const timeSlots: [number, number][] = [];
    for (const audio of fgAudioInfo) {
      const start = audio.insertTime;
      const end = Math.min(start + audio.duration, bgDuration);

      // 检测当前音频是否超出背景时长
      if (start >= bgDuration) {
        logger.error(`插入时间 ${start} 超过背景音频时长 ${bgDuration}`);
        throw new Error(`插入时间 ${start} 超过背景音频时长 ${bgDuration}`);
      }

      // 检测时间重叠
      for (const [existingStart, existingEnd] of timeSlots) {
        if (start < existingEnd && end > existingStart) {
          logger.error(
            `时间冲突：${start}-${end} 与 ${existingStart}-${existingEnd} 重叠`,
          );
          throw new Error(
            `时间冲突：${start}-${end} 与 ${existingStart}-${existingEnd} 重叠`,
          );
        }
      }
      timeSlots.push([start, end]);
    }

    // 构建 FFmpeg 滤镜链
    const filters = [
      // 背景音频处理
      `[0]volume=${backgroundAudio.volume ?? 1}[bg]`,
    ];

    // 每个前景音频处理
    fgAudioInfo.forEach((audio, index) => {
      const maxDuration = bgDuration - audio.insertTime;
      filters.push(
        `[${index + 1}]adelay=delays=${audio.insertTime * 1000}|${audio.insertTime * 1000}[delayed${index}]`,
        `[delayed${index}]atrim=0:${maxDuration}[trimmed${index}]`,
      );
    });

    // 混音处理
    const mixInputs = fgAudioInfo
      .map((_, index) => `[trimmed${index}]`)
      .join('');
    filters.push(
      `[bg]${mixInputs}amix=inputs=${fgAudioInfo.length + 1}:duration=longest`,
    );

    // 执行 FFmpeg 命令
    const ff = ffmpeg().input(backgroundAudio.path); // 添加背景音频

    // 逐个添加所有前景音频
    fgAudioInfo.forEach((audio) => {
      ff.input(audio.path);
    });

    // 设置复杂滤镜和输出参数
    ff.complexFilter(filters).outputOptions('-ac 2');

    // 设置输出文件并启动处理
    ff.save(outputPath)
      .on('progress', (progress) => {
        const percent = calculateProgress(progress.timemark, bgDuration);
        logger.info(Math.min(percent, 100));
        onProgress?.(Math.min(percent, 100));
      })
      .on('end', () => onComplete?.(outputPath))
      .on('error', (err) => {
        logger.error(err);
        onError?.(err);
      });
  } catch (err) {
    onError?.(err instanceof Error ? err : new Error('音频处理失败'));
  }
}

// 获取音频时长
async function getAudioDuration(path: string): Promise<number> {
  return new Promise((resolve, reject) => {
    ffmpeg.ffprobe(path, (err, metadata) => {
      if (err) return reject(err);
      resolve(metadata.format.duration || 0);
    });
  });
}

// 计算进度百分比
function calculateProgress(timemark: string, totalDuration: number): number {
  const [hours, minutes, seconds] = timemark.split(':').map(parseFloat);
  const currentTime = hours * 3600 + minutes * 60 + seconds;
  return Math.round((currentTime / totalDuration) * 100);
}
