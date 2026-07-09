import path from 'path';
import windowClass from '../../mainWindow';
import { fluentFfmpegFormat } from '../../../node/fluentFfmpegFormat';
import { isExistFolder, mkdirFolder } from '../../../node/utils';
import { FormatControlModel } from '../../store/video/format/formatControl';
import { VideoTaskConfigModel } from '../../store/video/task/taskConfig';
import { TaskListModel } from '../../store/video/task/taskList';
import { VideoTaskStatus } from '../../types/video/taskStatus';
import { IpcMainKey } from '../../../../consts';

export async function startVideoFormat(id: string) {
  // info 获取转码全局配置
  const config = await VideoTaskConfigModel.query();
  // info 配置全局-启动转换状态
  if (!config.formating) {
    VideoTaskConfigModel.update({
      formating: true,
    });
  }
  //info 获取指定转码任务详情
  const taskInfo = await TaskListModel.detail({ id });
  // info 进行ffmpeg调用 传入回调函数 实时修改进度
  if (taskInfo) {
    // info 进行缓存数据初始化
    await FormatControlModel.addFormat(taskInfo);
    // info 导出文件名称
    const exportFileName = taskInfo.rename;
    const formatType = taskInfo.formatType;
    // info 导出
    const exportFolder = path.join(taskInfo.exportPath, exportFileName);
    const exportFilePath = path.join(
      taskInfo.exportPath,
      exportFileName,
      `${exportFileName + taskInfo.formatType}`
    );

    // info 文件路径
    const filePath = taskInfo.filePath;
    // info 判断文件路径是否存在
    const isHaveFilePath = await isExistFolder(filePath);
    // info 判断导出文件夹是否存在
    const isHanveFolder = await isExistFolder(taskInfo.exportPath);

    // info 都存在进行转码启动
    if (isHanveFolder && isHaveFilePath) {
      // info 创建对应文件夹
      mkdirFolder(exportFolder);
      // info 调整指定转码任务为进行中
      FormatControlModel.startFormatProgress(id);
      // info前端检测该状态会自动进行socket连接监听
      fluentFfmpegFormat({
        filePath,
        exportPath: exportFilePath,
        exportType: formatType,
        onOk: async () => {
          const newConfig = await VideoTaskConfigModel.query();
          // info 完成转码 移除缓存数据
          FormatControlModel.updateFormatProgress(id, 100);
          // info 任务列表状态流转-同时清理缓存状态
          await FormatControlModel.removeFormatProgress(
            id,
            VideoTaskStatus.Done
          );
          setTimeout(() => {
            if (windowClass.mainWindow) {
              windowClass.mainWindow.webContents.send(
                IpcMainKey.VideoTaskFormatListen,
                []
              );
            }
          }, 500);
          // info 如开启自动转码 自动开启下一个
          if (newConfig.autoFormat) {
            await TaskListModel.autoStartFormat();
            return;
          }
          // 配置全局-结束转换状态
          VideoTaskConfigModel.update({
            formating: false,
          });
        },
        onError: async () => {
          // info 转换异常 移除数据-同时清理缓存状态
          await FormatControlModel.removeFormatProgress(
            id,
            VideoTaskStatus.Error
          );
          // info 配置全局-结束转换状态
          VideoTaskConfigModel.update({
            formating: false,
          });
          setTimeout(() => {
            if (windowClass.mainWindow) {
              windowClass.mainWindow.webContents.send(
                IpcMainKey.VideoTaskFormatListen,
                []
              );
            }
          }, 500);
        },
        onProgress: (data) => {
          FormatControlModel.updateFormatProgress(id, data);
        },
      });
    } else {
      new Error('路径不存在,请排查');
    }
  } else {
    new Error('未查询到对应转码任务');
  }
}
