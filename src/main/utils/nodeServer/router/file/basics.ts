// info 通用文件操作路由
import { NodeIPCServerUrl } from '../../consts/router';
import { handleFileSaveAs, handleFileWrite } from '../../server/file/save';
import { handleFileSelect } from '../../server/file/select';
import { handleSavePastedImage } from '../../server/file/savePastedImage';
import { handleCreateTemp } from '../../server/file/createTemp';
import { handleFileGet } from '../../server/file/get';
import { handleFileUpload } from '../../server/file/upload';

// info 文件操作路由映射
export default {
  [NodeIPCServerUrl.FileSaveAs]: handleFileSaveAs,
  [NodeIPCServerUrl.FileWrite]: handleFileWrite,
  [NodeIPCServerUrl.FileSelect]: handleFileSelect,
  [NodeIPCServerUrl.FileSavePastedImage]: handleSavePastedImage,
  [NodeIPCServerUrl.FileCreateTemp]: handleCreateTemp,
  [NodeIPCServerUrl.FileGet]: handleFileGet,
  [NodeIPCServerUrl.FileUpload]: handleFileUpload,
};
