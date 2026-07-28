// info 翻译历史记录路由
import { NodeIPCServerUrl } from '../../consts/router';
import { handleAdd, handleList, handleDelete, handleClear, handleExport } from '../../server/translate/history';

// info 翻译历史记录 CRUD 路由
export default {
  [NodeIPCServerUrl.TranslateHistoryAdd]: handleAdd,
  [NodeIPCServerUrl.TranslateHistoryList]: handleList,
  [NodeIPCServerUrl.TranslateHistoryDelete]: handleDelete,
  [NodeIPCServerUrl.TranslateHistoryClear]: handleClear,
  [NodeIPCServerUrl.TranslateExport]: handleExport,
};