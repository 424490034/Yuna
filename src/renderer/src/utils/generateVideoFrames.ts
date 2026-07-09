type GenerateVideoFramesOptions = {
  /** 每秒截取帧数，默认 1 */
  fps?: number;
  /** 缩略图宽度，默认 160 */
  width?: number;
  /** 进度回调函数 */
  onProgress?: (
    currentFrame: number,
    totalFrames: number,
    currentTime: number,
  ) => void;
};

type VideoFrame = string; // DataURL 格式

/**
 * 生成视频缩略图帧数组 (TypeScript 版本)
 * @param videoUrl 视频地址
 * @param options 配置选项
 * @returns 返回 DataURL 数组的 Promise
 */
export async function generateVideoFrames(
  videoUrl: string,
  options: GenerateVideoFramesOptions = {},
): Promise<VideoFrame[]> {
  const { fps = 1, width = 160, onProgress } = options;

  // 创建视频元素并设置属性
  const video = document.createElement('video');
  video.muted = true;
  video.crossOrigin = 'anonymous'; // 处理跨域资源
  video.src = videoUrl;

  // 等待元数据加载完成
  await new Promise<void>((resolve, reject) => {
    const cleanup = () => {
      video.removeEventListener('loadedmetadata', success);
      video.removeEventListener('error', fail);
    };

    const success = () => {
      cleanup();
      resolve();
    };

    const fail = (event: Event | string) => {
      cleanup();
      reject(typeof event === 'string' ? new Error(event) : event);
    };

    video.addEventListener('loadedmetadata', success);
    video.addEventListener('error', () => fail('视频加载失败'));
  });

  // 类型守卫确保 video 元素已准备好
  if (Number.isNaN(video.duration)) {
    throw new Error('无法获取视频时长');
  }

  // 计算关键参数
  const duration: number = video.duration;
  const totalFrames: number = Math.floor(duration * fps);
  const interval: number = 1 / fps;

  // 创建离屏 Canvas
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');

  if (!ctx) {
    throw new Error('无法获取 Canvas 2D 上下文');
  }

  // 设置 Canvas 尺寸
  canvas.width = width;
  canvas.height = (video.videoHeight / video.videoWidth) * width;

  const frames: VideoFrame[] = [];

  // 逐帧捕获
  for (let currentFrame = 0; currentFrame < totalFrames; currentFrame++) {
    const currentTime: number = currentFrame * interval;

    // 等待视频跳转到指定时间
    await new Promise<void>((resolve) => {
      const handleSeeked = () => {
        video.removeEventListener('seeked', handleSeeked);
        resolve();
      };

      video.addEventListener('seeked', handleSeeked);
      video.currentTime = currentTime;
    });

    // 绘制当前帧
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    // 生成 DataURL
    const frameData: string = canvas.toDataURL('image/jpeg', 0.7);
    frames.push(frameData);

    // 触发进度回调
    onProgress?.(currentFrame + 1, totalFrames, currentTime);
  }

  return frames;
}

// const exampleUsage = async () => {
//   try {
//     const frames = await generateVideoFrames('https://example.com/video.mp4', {
//       fps: 2,
//       width: 200,
//       onProgress: (current, total, time) => {
//         console.log(`生成进度: ${current}/${total} (${time.toFixed(1)}s)`);
//       }
//     });

//     // 显示缩略图
//     const container = document.getElementById('thumbnails');
//     if (container) {
//       container.innerHTML = frames
//         .map(url => `<img src="${url}" class="thumbnail" />`)
//         .join('');
//     }
//   } catch (error) {
//     console.error('缩略图生成失败:', error instanceof Error ? error.message : error);
//   }
// };
