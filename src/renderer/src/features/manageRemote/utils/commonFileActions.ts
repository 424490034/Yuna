import axios from 'axios';
import { message } from 'antd';
import type { CommonFileUploadResponse } from '../../../../../main/utils/nodeServer/server/commonFiles/types';

// info 触发浏览器下载文件（通过 manage-api 下载端点）
// info 服务端会设置 Content-Disposition: attachment 头
export const downloadCommonFile = async (
  filePath: string,
  fileName?: string,
): Promise<void> => {
  try {
    // info 直接构造下载URL（GET请求，浏览器原生触发下载）
    const url = `${window.location.origin}/common/files/download?path=${encodeURIComponent(filePath)}`;

    // info 使用 a 标签触发下载（保留浏览器原生下载体验）
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName ?? '';
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  } catch (error) {
    message.error('下载文件失败');
    throw error;
  }
};

// info 上传文件到指定目录（multipart/form-data）
// info files: 待上传的文件列表
// info targetPath: 目标目录路径
// info onProgress: 上传进度回调（0-100）
export const uploadCommonFiles = async (
  files: File[],
  targetPath: string,
  onProgress?: (percent: number) => void,
): Promise<CommonFileUploadResponse> => {
  const formData = new FormData();
  formData.append('targetPath', targetPath);

  for (const file of files) {
    formData.append('files', file);
  }

  const { data } = await axios.post<CommonFileUploadResponse>(
    `${window.location.origin}/manage-api/common/files/upload`,
    formData,
    {
      headers: {
        'Content-Type': 'multipart/form-data',
      },
      onUploadProgress: (event) => {
        if (onProgress && event.total) {
          const percent = Math.round((event.loaded * 100) / event.total);
          onProgress(percent);
        }
      },
    },
  );

  return data;
};
