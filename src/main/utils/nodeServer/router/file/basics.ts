// info 通用文件操作路由
import { NodeIPCServerUrl } from '../../consts/router';
import { handleFileSaveAs, handleFileWrite } from '../../server/file/save';

// info 文件操作路由映射
export default {
  [NodeIPCServerUrl.FileSaveAs]: handleFileSaveAs,
  [NodeIPCServerUrl.FileWrite]: handleFileWrite,
};
