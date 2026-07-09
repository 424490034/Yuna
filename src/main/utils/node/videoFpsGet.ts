import ffmpeg from 'fluent-ffmpeg';

function getFrameRate(videoPath: string): Promise<number> {
  return new Promise((resolve, reject) => {
    ffmpeg.ffprobe(videoPath, (err, metadata) => {
      if (err) {
        return reject(err);
      }
      const videoStream = metadata.streams.find(
        (stream) => stream.codec_type === 'video'
      );
      if (videoStream && videoStream.avg_frame_rate) {
        const [numerator, denominator] = videoStream.avg_frame_rate
          .split('/')
          .map(Number);
        const frameRate = numerator / denominator;
        resolve(frameRate);
      } else {
        reject(new Error('No frame rate information found'));
      }
    });
  });
}

export async function videoFpsGet(videoPaths: string[]) {
  try {
    const frameRates = await Promise.all(videoPaths.map(getFrameRate));
    const lowestFrameRate = Math.min(...frameRates);

    return Math.ceil(lowestFrameRate);
  } catch (_error) {
    return 30;
  }
}
