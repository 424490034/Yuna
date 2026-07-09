// info 此为node子线程独立进程任务
/* eslint-disable @typescript-eslint/no-var-requires */
/* eslint-disable @typescript-eslint/no-require-imports */
const path = require('path');
const { spawn } = require('child_process');

// 解构从主进程传递的参数
const [videoPath, size, folderPath, ffmpegPath,ipcOnceKey] = process.argv.slice(2);

// 子进程执行的视频截图逻辑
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

// 执行任务并将结果发送回主进程
videoGetInitCover()
  .then((result) => {
    process.send(result); // 将结果返回给主进程
  })
  .catch((error) => {
    process.send({ error: error.message }); // 将错误返回给主进程
  });
