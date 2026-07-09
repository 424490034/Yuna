// info 扫描模块
import ScanRouter from './scan';

// info 系统硬件模块信息
import ComputerBasicsConfigFunc from '../../server/computer/basicsInfo';
import CpuInfoFunc from '../../server/computer/cpu/info';
import GpuInfoFunc from '../../server/computer/gpu/info';
import MemoryInfoFunc from '../../server/computer/memory/info';
import BatteryInfoFunc from '../../server/computer/battery/info';
import SystemInfoFunc from '../../server/computer/system/info';
import NetworkInfoFunc from '../../server/computer/network/info';

// info 系统模块 声音模块
import SystemVolumeUpdateFunc from '../../server/computer/loudness/update';
import SystemVolumeBasicsFunc from '../../server/computer/loudness/query';
import SystemVolumeMuteFunc from '../../server/computer/loudness/mute';

// info 系统模块 电源模块
import SystemPowerUpdateFunc from '../../server/computer/power/update';
import SystemPowerQueryFunc from '../../server/computer/power/query';

// info 系统模块 显示器模块
import SystemMonitorUpdateFunc from '../../server/computer/monitor/update';
import SystemMonitorQueryFunc from '../../server/computer/monitor/query';

// info 系统模块 麦克风模块
import SystemMicrophoneUpdateFunc from '../../server/computer/microphone/update';
import SystemMicrophoneQueryFunc from '../../server/computer/microphone/query';

import { NodeIPCServerUrl } from '../../consts/router';

// info 系统快捷打开模块
import SystemFileQuickAddFunc from '../../server/systemFile/quickAdd';
import SystemFileQuickFunc from '../../server/systemFile/quickQuery';

// info 系统模块 快捷键模块
import SystemShortcutAppAddFunc from '../../server/desktopLnk/shortcut/add';
import SystemShortcutAppDelFunc from '../../server/desktopLnk/shortcut/del';
import SystemShortcutAppEditFunc from '../../server/desktopLnk/shortcut/edit';
import SystemShortcutAppQueryFunc from '../../server/desktopLnk/shortcut/query';
import SystemShortcutAppDetailFunc from '../../server/desktopLnk/shortcut/detail';

// info 系统模块 默认路径获取
import SystemFolderPathsFunc from '../../server/computer/system/folderPath';

export default {
  ...ScanRouter,
  [NodeIPCServerUrl.ComputerBasicsConfig]: ComputerBasicsConfigFunc,
  [NodeIPCServerUrl.CpuInfo]: CpuInfoFunc,
  [NodeIPCServerUrl.GpuInfo]: GpuInfoFunc,
  [NodeIPCServerUrl.MemoryInfo]: MemoryInfoFunc,
  [NodeIPCServerUrl.BatteryInfo]: BatteryInfoFunc,
  [NodeIPCServerUrl.SystemInfo]: SystemInfoFunc,
  [NodeIPCServerUrl.NetworkInfo]: NetworkInfoFunc,

  // info 系统模块 快捷键模块
  [NodeIPCServerUrl.SystemShortcutAppAdd]: SystemShortcutAppAddFunc,
  [NodeIPCServerUrl.SystemShortcutAppDel]: SystemShortcutAppDelFunc,
  [NodeIPCServerUrl.SystemShortcutAppEdit]: SystemShortcutAppEditFunc,
  [NodeIPCServerUrl.SystemShortcutAppQuery]: SystemShortcutAppQueryFunc,
  [NodeIPCServerUrl.SystemShortcutAppDetail]: SystemShortcutAppDetailFunc,
  // info 系统模块 声音模块
  [NodeIPCServerUrl.SystemVolumeUpdate]: SystemVolumeUpdateFunc,
  [NodeIPCServerUrl.SystemVolumeBasics]: SystemVolumeBasicsFunc,
  [NodeIPCServerUrl.SystemVolumeMute]: SystemVolumeMuteFunc,

  // info 系统模块 电源模块
  [NodeIPCServerUrl.SystemPowerUpdate]: SystemPowerUpdateFunc,
  [NodeIPCServerUrl.SystemPowerQuery]: SystemPowerQueryFunc,

  // info 系统模块 显示器模块
  [NodeIPCServerUrl.SystemMonitorUpdate]: SystemMonitorUpdateFunc,
  [NodeIPCServerUrl.SystemMonitorQuery]: SystemMonitorQueryFunc,

  // info 系统模块 麦克风模块
  [NodeIPCServerUrl.SystemMicrophoneUpdate]: SystemMicrophoneUpdateFunc,
  [NodeIPCServerUrl.SystemMicrophoneQuery]: SystemMicrophoneQueryFunc,

  // info 系统快捷打开模块
  [NodeIPCServerUrl.SystemFileQuickAdd]: SystemFileQuickAddFunc,
  [NodeIPCServerUrl.SystemFileQuickQuery]: SystemFileQuickFunc,

  // info 系统模块 默认路径获取
  [NodeIPCServerUrl.SystemFolderPaths]: SystemFolderPathsFunc,
};
