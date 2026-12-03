import type { MacMenuItem } from '../../providers/ContextMenuProvider';
import { MacContextActionKeys } from './contextMenuKeys';
import { CODE_CLI_MENU_KEY } from '../../utils/codeCliMenu';
import { IconSize } from '../../consts/dock';
import { AudioVisualizationVariantOptions } from '../../../../components/AudioVisualization/consts/types';
import { AudioFrequencySourceKeys } from '../../../../components/AudioVisualization/types/audioFrequencyConsts';

export const MacDesktopMenus: MacMenuItem[] = [
  {
    label: '查看',
    children: [
      {
        label: '大图标',
        action: MacContextActionKeys.ChangeIconSize,
        payload: IconSize.Large,
      },
      {
        label: '中等图标',
        action: MacContextActionKeys.ChangeIconSize,
        payload: IconSize.Medium,
      },
      {
        label: '小图标',
        action: MacContextActionKeys.ChangeIconSize,
        payload: IconSize.Small,
      },
      { label: '', type: 'hr' },
      {
        label: '显示桌面图标',
        action: MacContextActionKeys.DeskToggleIcons,
      },
    ],
  },
  { label: '刷新', action: MacContextActionKeys.Refresh },
  { label: '', type: 'hr' },
  {
    label: '终端命令',
    children: [
      {
        label: '系统 cmd',
        action: MacContextActionKeys.OpenTerminal,
        payload: '/',
      },
      {
        label: '系统 PowerShell',
        action: MacContextActionKeys.OpenPershell,
        payload: '/',
      },
      {
        label: '终端集成',
        action: MacContextActionKeys.OpenTerminalIntegration,
        payload: '/',
      },
    ],
  },
  // info 编码 CLI 子菜单，children 由桌面运行时按已安装工具动态注入，
  // info maxHeight 限制二级 CLI 列表滚动高度
  {
    key: CODE_CLI_MENU_KEY,
    label: '编码 CLI',
    children: [],
    maxHeight: 450,
  },
  { label: '', type: 'hr' },
  {
    label: '乐享壁纸',
    children: [
      { label: '上一壁纸', action: MacContextActionKeys.WallpaperPrev },
      { label: '播放/暂停', action: MacContextActionKeys.WallpaperPlayPause },
      { label: '下一壁纸', action: MacContextActionKeys.WallpaperNext },
    ],
  },
  {
    label: '快捷栏位置',
    children: [
      {
        label: '顶部',
        action: MacContextActionKeys.DockPositionChange,
        payload: 'top',
      },
      {
        label: '底部',
        action: MacContextActionKeys.DockPositionChange,
        payload: 'bottom',
      },
      {
        label: '左侧',
        action: MacContextActionKeys.DockPositionChange,
        payload: 'left',
      },
      {
        label: '右侧',
        action: MacContextActionKeys.DockPositionChange,
        payload: 'right',
      },
    ],
  },
  {
    label: '菜单栏位置',
    children: [
      {
        label: '顶部',
        action: MacContextActionKeys.MenuBarPositionChange,
        payload: 'top',
      },
      {
        label: '底部',
        action: MacContextActionKeys.MenuBarPositionChange,
        payload: 'bottom',
      },
      {
        label: '左侧',
        action: MacContextActionKeys.MenuBarPositionChange,
        payload: 'left',
      },
      {
        label: '右侧',
        action: MacContextActionKeys.MenuBarPositionChange,
        payload: 'right',
      },
    ],
  },
  { label: '', type: 'hr' },
  {
    label: '音频可视化',
    children: [
      { label: '开启', action: MacContextActionKeys.AudioVisualizationOpen },
      { label: '关闭', action: MacContextActionKeys.AudioVisualizationClose },
    ],
  },
  {
    label: '音频来源',
    children: [
      {
        label: '系统音频',
        action: MacContextActionKeys.AudioVisualizationAudioSourceChange,
        payload: AudioFrequencySourceKeys.SystemAudio,
      },
      {
        label: '麦克风',
        action: MacContextActionKeys.AudioVisualizationAudioSourceChange,
        payload: AudioFrequencySourceKeys.Microphone,
      },
      {
        label: '系统音频和麦克风',
        action: MacContextActionKeys.AudioVisualizationAudioSourceChange,
        payload: AudioFrequencySourceKeys.SystemAudioAndMicrophone,
      },
      {
        label: '关闭',
        action: MacContextActionKeys.AudioVisualizationAudioSourceChange,
        payload: AudioFrequencySourceKeys.Off,
      },
    ],
  },

  {
    label: '可视化选择',
    children: AudioVisualizationVariantOptions.map((opt) => ({
      label: opt.label,
      action: MacContextActionKeys.AudioVisualizationVariantChange,
      payload: opt.value,
    })),
  },

  { label: '', type: 'hr' },
  {
    label: '硬件性能监控',
    children: [
      {
        label: '开启',
        action: MacContextActionKeys.WindowSystemPerformanceOpen,
      },
      {
        label: '关闭',
        action: MacContextActionKeys.WindowSystemPerformanceClose,
      },
    ],
  },
  {
    label: '壁纸纯享模式',
    children: [
      { label: '开启', action: MacContextActionKeys.ControlOpen },
      { label: '关闭', action: MacContextActionKeys.ControlHidden },
    ],
  },
  {
    label: '屏幕设置',
    action: MacContextActionKeys.WindowSystemPerformanceScreen,
  },
];
