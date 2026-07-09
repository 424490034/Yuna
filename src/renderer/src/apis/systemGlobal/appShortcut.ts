import { UpdateAppShortcutRequest } from '../../../../main/utils/nodeServer/server/systemGlobalControl/appShortcut/update';
import { NodeIPCServerUrl } from '../../consts/request';
import { useRequest } from '../../hooks/useRequest';

// info 开启/关闭桌面应用快捷键注册
export const useUpdateGlobalAppShortcut = () =>
  useRequest<void, UpdateAppShortcutRequest>(
    {
      url: NodeIPCServerUrl.SystemGlobalUpdateAppShortcut,
      method: 'post',
    },
    {
      manual: true,
    }
  );
