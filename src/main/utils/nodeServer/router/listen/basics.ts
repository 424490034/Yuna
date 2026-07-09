import { NodeIPCServerUrl } from '../../consts/router';
import ListenToResponderFunc from '../../server/listen/responder';

export default {
  [NodeIPCServerUrl.ListenToResponder]: ListenToResponderFunc,
};
