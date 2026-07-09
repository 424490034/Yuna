import ffmpeg from 'fluent-ffmpeg';
import { getFfmpegPath } from './ffmpeg';

const { ffmpegPath } = getFfmpegPath();

ffmpeg.setFfmpegPath(ffmpegPath);

// info 视频切片- demo阶段
type VideoFfmpegSliceUpProps = {
  filePath: string;
  exportPath: string;
  onOk: () => void;
  onProgress: (percent: number) => void;
  onError: () => void;
  segmentDuration: number;
};

export function videoFfmpegSliceUp({
  filePath,
  exportPath,
  onOk,
  onError,
  onProgress,
  segmentDuration,
}: VideoFfmpegSliceUpProps) {
  let totalTime: number;

  ffmpeg(filePath)
    .outputOptions('-c copy')
    .outputOptions('-f segment')
    .outputOptions(`-segment_time ${segmentDuration}`) // info 指定视频切割时长
    .outputOptions('-reset_timestamps 1')
    .outputOptions('-map 0')
    .output(exportPath)
    .on('codecData', (data) => {
      // HERE YOU GET THE TOTAL TIME
      totalTime = parseInt(data.duration.replace(/:/g, ''));
    })
    .on('progress', (progress) => {
      // 监听切片进度
      const time = parseInt(progress.timemark.replace(/:/g, ''));
      const percent = (time / totalTime) * 100;

      onProgress(percent);
    })
    .on('end', () => {
      // 监听结束
      onOk();
    })
    .on('error', () => {
      onError();
    })
    .run(); // 执行
}
