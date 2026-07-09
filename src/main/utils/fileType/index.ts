import { SystemFile } from '../../consts/fileType';
import { SystemFileKeys } from '../../consts/fileType/type';
import { isEmptyFolder, isExistFolder, isStatFolder } from '../node/utils';
import { QuickOpenListModel } from '../nodeServer/store/systemFile/quickOpenList';
import { folderImagesToPdf } from '../pdfAction/imagesToPdf';
import { pdfCompress } from '../pdfAction/pdfCompress';
import { batchFormatWebp } from './folderActions/bacthFormatWebp';
import { folderCompressAction } from './folderActions/compressAction';
import { shareFolderToServe } from './folderActions/shareFolderToServe';
import { imageFileVerify } from './imageFile';
import { fileTypeImageFormat } from './imageFormat';
import { projectPathVerify } from './projectFile';
import { quickProject } from './quickLogics/quickFolder';
import { quickTerminal } from './quickLogics/quickTerminal';
import { quickVideo } from './quickLogics/quickVideo';
import { videoFileVerify } from './videoFile';
import path from 'node:path';

/**
 * 支持的文档文件扩展名
 */
const DOCUMENT_EXTENSIONS = ['txt', 'md', 'markdown', 'pdf'];

/**
 * 检测文件是否为文档类型(txt/md/markdown/pdf)
 * @param filePath - 文件路径
 * @returns SystemFile 或 null
 */
function documentFileVerify(filePath: string): SystemFile | null {
  const ext = path.extname(filePath).slice(1).toLowerCase();

  if (!DOCUMENT_EXTENSIONS.includes(ext)) {
    return null;
  }

  return {
    type: SystemFileKeys.Document,
    path: filePath,
    isHave: true,
  };
}

export type FileFormatType =
  | 'format_image_to_png'
  | 'format_image_to_jpeg'
  | 'format_image_to_webp'
  | 'compress_image';

// info 不返回即为内部逻辑 不需要进行交互
export async function systemArgvHandout(filePath: string, argv: string[] = []) {
  // info 检查是否为快捷项目创建
  const isCreateProject = argv.indexOf('create_project') !== -1;

  // info 检测是否为快捷视频
  const isOpenVideo = argv.indexOf('open_video') !== -1;

  // info 检查是否为软件终端
  const isTerminal = argv.indexOf('open_terminal') !== -1;

  // info 检查是否为文件夹图片压缩
  const isImageCompress = argv.indexOf('folder_compress_image') !== -1;

  // info 检查是否为图片pdf合成
  const isCompoundImageToPdf =
    argv.indexOf('folder_compound_image_to_pdf') !== -1;

  // info 检查是否为文件夹共享
  const isShareFolderToServe = argv.indexOf('share_folder_to_serve') !== -1;

  // info 检查是否为图片转换逻辑
  // info 图片转码为png
  const imageFormatPng =
    argv.indexOf('format_image_to_png') !== -1 ? 'format_image_to_png' : false;

  // info 图片转码为jpeg
  const imageFormatJpeg =
    argv.indexOf('format_image_to_jpeg') !== -1
      ? 'format_image_to_jpeg'
      : false;

  // info 图片转码为webp
  const imageFormatWebp =
    argv.indexOf('format_image_to_webp') !== -1
      ? 'format_image_to_webp'
      : false;

  // info 图片转码为gif
  const imageFormatGif =
    argv.indexOf('format_image_to_gif') !== -1 ? 'format_image_to_gif' : false;
  // info 图片压缩
  const imageCompress =
    argv.indexOf('compress_image') !== -1 ? 'compress_image' : false;
  // info pdf压缩
  const isPdfCompress =
    argv.indexOf('compress_pdf') !== -1 ? 'compress_pdf' : false;

  // info 文件夹批量转码webp
  const batchImageToWebp =
    argv.indexOf('folder_format_image_to_webp') !== -1
      ? 'compress_image'
      : false;

  // info 右键菜单查看图片/视频/音频文件
  const isLookImageAndVideo = argv.indexOf('look_imageAndVideo') !== -1;

  const validFormats = [
    imageFormatPng,
    imageFormatJpeg,
    imageFormatWebp,
    imageCompress,
    imageFormatGif,
  ].filter((item) => !!item);

  if (validFormats.length > 0) {
    return fileTypeImageFormat(filePath, validFormats[0] as FileFormatType);
  }

  if (isLookImageAndVideo) {
    return {
      type: SystemFileKeys.ImageAndVideo,
      path: filePath,
      isHave: true,
    };
  }

  if (isImageCompress) {
    return await folderCompressAction(filePath);
  }

  if (isCompoundImageToPdf) {
    return await folderImagesToPdf(filePath);
  }

  if (isPdfCompress) {
    return await pdfCompress(filePath);
  }

  if (batchImageToWebp) {
    return await batchFormatWebp(filePath);
  }

  if (isShareFolderToServe) {
    return await shareFolderToServe(filePath);
  }

  if (isCreateProject) {
    // todo 待开发
    const createData = await quickProject(filePath);
    if (createData) {
      return createData;
    }
  }

  if (isOpenVideo) {
    // todo 待开发
    const videoData = await quickVideo(filePath);

    if (videoData) {
      return videoData;
    }
  }

  if (isTerminal) {
    // todo 待开发
    const terminalData = await quickTerminal(filePath);
    if (terminalData) {
      return terminalData;
    }
  }

  // todo 待开发
  return await systemFileTypeFormat(filePath);
}

export async function systemFileTypeFormat(
  filePath: string,
): Promise<SystemFile> {
  // info 检查路径是否存在
  const isHave = (await isExistFolder(filePath)) as boolean;

  // info 判断是否为文件夹
  const isFolder = isStatFolder(filePath);

  if (isFolder) {
    // info 进行项目路径比对
    const projectType = await projectPathVerify(filePath);

    if (projectType) {
      // info 进行数据埋点
      QuickOpenListModel.add(projectType);
      return projectType;
    }

    // info 检查是否为空文件夹 进入终端
    const isEmptyFolderFile = isEmptyFolder(filePath);

    if (isEmptyFolderFile) {
      // info 默认返回非空文件夹
      const emptyFolderInitReturn = {
        type: SystemFileKeys.Terminal,
        path: filePath,
        isHave,
      };
      // info 进行数据埋点
      QuickOpenListModel.add(emptyFolderInitReturn);
      return emptyFolderInitReturn;
    }

    // info 默认返回非空文件夹
    const folderInitReturn = {
      type: SystemFileKeys.Folder,
      path: filePath,
      isHave,
    };
    // info 进行数据埋点
    QuickOpenListModel.add(folderInitReturn);
    return folderInitReturn;
  }
  // info 判断是否为视频
  const videoType = await videoFileVerify(filePath);
  if (videoType) {
    // info 进行数据埋点
    QuickOpenListModel.add(videoType);
    return videoType;
  }

  // info 判断是否为音频
  const audioType = await videoFileVerify(filePath, true);
  if (audioType) {
    // info 进行数据埋点
    QuickOpenListModel.add(audioType);
    return audioType;
  }

  // info 判断是否为图片
  const imageType = await imageFileVerify(filePath);
  if (imageType) {
    // info 进行数据埋点
    QuickOpenListModel.add(imageType);
    return imageType;
  }

  // info 判断是否为文档文件(txt/md/markdown/pdf)
  const documentType = documentFileVerify(filePath);
  if (documentType) {
    QuickOpenListModel.add(documentType);
    return documentType;
  }

  // info 未命中默认返回为普通文件
  const initReturn = {
    type: SystemFileKeys.None,
    path: filePath,
    isHave,
  };

  // info 进行数据埋点
  QuickOpenListModel.add(initReturn);
  return initReturn;
}
