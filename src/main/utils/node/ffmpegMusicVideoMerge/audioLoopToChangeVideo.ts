// info 音频先循环指定次数后 在进行音视频合并
import ffmpeg from 'fluent-ffmpeg';
import path from 'path';
import { getFileName, isExistFolder, unlinkFile } from '../utils';
import { winNotification } from '../../ElectronNotification';
import { v4 as uuidV4 } from 'uuid';
import { FFmpegVideoChangeAudio } from './videoChangeAudio';
import { getAudioDuration } from './utils/audioInfo';
import { dynamicLogCreate } from '../../logger';

export type FFmpegAudioLoopToChangeVideoProps = {
  videoSrc: string;
  audioSrc: string;
  outputSrc: string;
  loop?: number;
  onProgress?: (percent: string, step: number) => void; //  step 0 循环音频 step 1 循环视频 step 2 合并音频
  onOk?: (outputSrc: string) => void;
  onError?: () => void;
};

export const FFmpegAudioLoopToChange = async function (
  props: FFmpegAudioLoopToChangeVideoProps,
) {
  const { videoSrc, audioSrc, loop = 2, onError, ...rest } = props;

  // info 检查文件是否存在
  const isHaveVideo = await isExistFolder(videoSrc);

  const isHaveAudio = await isExistFolder(audioSrc);

  if (!isHaveVideo || !isHaveAudio) {
    winNotification({
      title: '文件检查失败',
      body: '传入文件路径无效',
    });
    return;
  }

  const fileName = getFileName(videoSrc);

  const logger = dynamicLogCreate(`${fileName}_AudioLoop`);

  const audioDuration = await getAudioDuration(audioSrc);

  // info 进行音频循环
  const fileDir = path.dirname(audioSrc); // 获取输入文件夹路径

  const loopAudio = path.join(fileDir, `${uuidV4()}.mp3`); // 拼接成新的文件路径

  ffmpeg()
    .input(audioSrc)
    .inputOptions(`-stream_loop ${loop <= 2 ? 2 : loop - 1}`) // `-1` 是因为默认输入会播放一次，循环次数减去 1
    .outputOptions(`-t ${audioDuration * loop}`)
    .outputOptions('-c copy')
    .outputOptions('-c:a libmp3lame') // 强制将音频转换为 MP3 格式
    .outputOptions('-b:a 320k') // 可选，设置比特率
    .output(loopAudio)
    .on('progress', (progress) => {
      // eslint-disable-next-line no-console
      logger.info<string | number>(progress.timemark, 0);
      rest?.onProgress?.(progress.timemark, 0);
    })
    .on('end', async () => {
      FFmpegVideoChangeAudio({
        ...rest,
        videoSrc,
        audioSrc: loopAudio,
        onError: () => {
          onError?.();
          unlinkFile(loopAudio);
        },
        onOk: (data) => {
          rest.onOk?.(data);
          unlinkFile(loopAudio);
        },
      });
    })
    .on('error', async (err) => {
      const isHaveLoopVideo = await isExistFolder(loopAudio);
      if (isHaveLoopVideo) unlinkFile(loopAudio);
      onError?.();
      winNotification({
        title: '音频循环替换失败',
        body: `发生错误: ${err}`,
      });
    })
    .run();
};
