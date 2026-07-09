import ffmpeg from 'fluent-ffmpeg';

type VideoInfo = {
  bitrate: string | undefined;
  width: number | undefined;
  height: number | undefined;
  fps: number;
};

// 获取视频文件的基本信息
const getVideoInfo = (filePath: string) =>
  new Promise((resolve, reject) => {
    ffmpeg.ffprobe(filePath, (err, metadata) => {
      if (err) return reject(err);

      const stream = metadata.streams[0]; // 通常使用第一个视频流
      const info = {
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

// 比较多个视频的属性
export const compareVideos = async (videoFiles: string[]) => {
  const videoInfos = (await Promise.all(
    videoFiles.map((file) => getVideoInfo(file))
  )) as VideoInfo[];

  // 取第一个视频的信息作为基准
  const baseInfo = videoInfos[0];

  // 判断所有视频是否匹配
  const allMatch = videoInfos.every(
    (info) =>
      info.bitrate === baseInfo.bitrate &&
      info.width === baseInfo.width &&
      info.height === baseInfo.height &&
      info.fps === baseInfo.fps
  );

  return allMatch;
};
