// info 此为node子线程独立线程任务
/* eslint-disable @typescript-eslint/no-var-requires */
/* eslint-disable @typescript-eslint/no-require-imports */
const { workerData, parentPort } = require('worker_threads');
const { spawn } = require('child_process');
const path = require('path');

// info 解构从主线程传递的参数
const { videoPath, size, folderPath,ffmpegPath,ipcOnceKey } = workerData;

// info 子线程执行的核心逻辑
function videoGetInitCover() {
  const name = ipcOnceKey;
  const coverImage = `${name}.jpeg`;
  const outputPath = path.join(folderPath, coverImage);

  return new Promise((resolve, reject) => {
    const args = [
      '-i', videoPath,                 // 输入视频路径
      '-vf', 'select=eq(pict_type\\,I)', // 仅选择 I 帧
      '-vsync', 'vfr',                 // 保证帧率一致
      '-frames:v', '1',                // 仅输出一帧
      '-s', size,                      // 设置输出分辨率
      outputPath                       // 输出路径
    ];

    const ffmpegProcess = spawn(ffmpegPath, args);

    ffmpegProcess.on('close', (code) => {
      if (code === 0) {
        resolve({
          fileName: coverImage,
          filePath: outputPath,
        });
      } else {
        reject(new Error(`ffmpeg process exited with code ${code}`));
      }
    });

    ffmpegProcess.on('error', (err) => {
      reject(err);
    });
  });
}

// 执行任务并将结果发送回主线程
videoGetInitCover()
  .then((result) => {
    parentPort?.postMessage(result); // 将结果返回给主线程
  })
  .catch((error) => {
    parentPort?.postMessage({ error: error.message }); // 将错误返回给主线程
  });
