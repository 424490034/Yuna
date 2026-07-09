import { PublicNodeIPCServerUrl } from '../../consts/publicRouter';
import ComputerBasicsInfoFunc from '../../server/computer/basicsInfo';

export default {
  [PublicNodeIPCServerUrl.ComputerBasicsInfo]: ComputerBasicsInfoFunc,
};
