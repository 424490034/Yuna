/** 插件安装来源标识 */
export type PluginInstallSourceType =
  | 'path'
  | 'url'
  | 'upload'
  | 'registry';

/** 插件安装来源描述 */
export type PluginInstallSource =
  | {
      /** 来源类型 */
      type: 'path';
      /** 服务器本地来源路径 */
      sourcePath: string;
    }
  | {
      /** 来源类型 */
      type: 'url';
      /** 远程下载地址 */
      url: string;
    }
  | {
      /** 来源类型 */
      type: 'upload';
      /** 上传文件名 */
      fileName: string;
      /** 上传包内容 */
      content: Buffer;
    }
  | {
      /** 来源类型 */
      type: 'registry';
      /** 注册表插件标识 */
      id: string;
      /** 可选目标版本 */
      version?: string;
    };
