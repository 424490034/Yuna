import { NodeIPCServerUrl } from '../../consts/router';
import add from '../../server/videoCollection/list/add';
import edit from '../../server/videoCollection/list/edit';
import del from '../../server/videoCollection/list/del';
import query from '../../server/videoCollection/list/query';
import detail from '../../server/videoCollection/list/detail';
import bindAdd from '../../server/videoCollection/bind/add';
import bindDel from '../../server/videoCollection/bind/del';
import bindEdit from '../../server/videoCollection/bind/edit';

const VideoCollectionRouter = {
  [NodeIPCServerUrl.VideoCollectionAdd]: add,
  [NodeIPCServerUrl.VideoCollectionEdit]: edit,
  [NodeIPCServerUrl.VideoCollectionDel]: del,
  [NodeIPCServerUrl.VideoCollectionQuery]: query,
  [NodeIPCServerUrl.VideoCollectionDetail]: detail,
  [NodeIPCServerUrl.VideoCollectionBindAssignVideo]: bindAdd,
  [NodeIPCServerUrl.VideoCollectionDelAssignVideo]: bindDel,
  [NodeIPCServerUrl.VideoCollectionEditAssignVideo]: bindEdit,
};

export default VideoCollectionRouter;
