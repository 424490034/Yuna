import { NodeIPCServerUrl } from '../../consts/router';
import AppAITranslateFunc from '../../server/app/ai/translate';

// info App 翻译路由
export default {
  [NodeIPCServerUrl.AppAITranslate]: AppAITranslateFunc,
};