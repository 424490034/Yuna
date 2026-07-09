export enum SystemFileKeys {
  Video = 'video', // info 视频文件
  Audio = 'audio', // info 音频文件
  Image = 'image', // info 图片
  Folder = 'folder', // info 文件夹
  File = 'file', // info 文件
  ProjectFolder = 'projectFolder', // info 判断是否为项目 通过与数据库中的项目地址判断
  None = 'none', // info 未知文件
  Terminal = 'terminal', // info 空文件夹默认为终端
  ImageAndVideo = 'imageAndVideo', // info 通过应用查看视频/图片/音频
  Document = 'document', // info 文档文件(txt/md/pdf)
}

export const SystemFileDict = {
  [SystemFileKeys.Video]: '视频文件',
  [SystemFileKeys.Audio]: '音频文件',
  [SystemFileKeys.Image]: '图片文件',
  [SystemFileKeys.Folder]: '文件夹',
  [SystemFileKeys.File]: '普通文件',
  [SystemFileKeys.ProjectFolder]: '项目文件夹',
  [SystemFileKeys.None]: '未知文件',
  [SystemFileKeys.Terminal]: '终端文件夹',
  [SystemFileKeys.ImageAndVideo]: '音视频查看',
  [SystemFileKeys.Document]: '文档文件',
};
