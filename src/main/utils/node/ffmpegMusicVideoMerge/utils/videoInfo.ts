import ffmpeg from 'fluent-ffmpeg';

type VideoInfo = {
  bitrate: string | undefined;
  width: number | undefined;
  height: number | undefined;
  fps: number;
  duration: number | undefined;
};

// 获取视频文件的基本信息
export const getVideoInfo = (filePath: string): Promise<VideoInfo> =>
  new Promise((resolve, reject) => {
    ffmpeg.ffprobe(filePath, (err, metadata) => {
      if (err) return reject(err);

      const stream = metadata.streams[0]; // 通常使用第一个视频流

      const info = {
        duration: stream.duration,
        bitrate: stream.bit_rate,
        width: stream.width,
        height: stream.height,
        fps:
          (((stream.r_frame_rate || stream.avg_frame_rate) as string).split(
            '/'
          )[0] as unknown as number) /
            (((stream.r_frame_rate || stream.avg_frame_rate) as string).split(
              '/'
            )[1] as unknown as number) || 0,
      };

      resolve(info as VideoInfo);
    });
  });
