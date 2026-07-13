// info Prompt 管理器路由映射
import { NodeIPCServerUrl } from '../../consts/router';
import {
  promptListHandler,
  promptDetailHandler,
  promptCreateHandler,
  promptUpdateHandler,
  promptDeleteHandler,
} from '../../server/ai/prompt';

export default {
  [NodeIPCServerUrl.PromptList]: promptListHandler,
  [NodeIPCServerUrl.PromptDetail]: promptDetailHandler,
  [NodeIPCServerUrl.PromptCreate]: promptCreateHandler,
  [NodeIPCServerUrl.PromptUpdate]: promptUpdateHandler,
  [NodeIPCServerUrl.PromptDelete]: promptDeleteHandler,
};