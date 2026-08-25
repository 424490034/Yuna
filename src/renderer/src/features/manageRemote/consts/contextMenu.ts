/**
 * 综合管理页面 — 右键菜单白名单
 * 仅保留需求中指定的功能项，移除终端命令、硬件性能监控、屏幕设置
 */
import { MacContextActionKeys } from './contextMenuKeys';
import { IconSize } from './dock';
import {
  AudioVisualizationVariantOptions,
  AudioFrequencySourceKeys,
} from './audioConsts';

// info Mac右键菜单项数据结构
export interface MacMenuItem {
  label: string;
  action?: string;
  payload?: unknown;
  type?: 'hr' | 'menu';
  checked?: boolean;
  dot?: boolean;
  disabled?: boolean;
  children?: MacMenuItem[];
  key?: string;
  params?: Record<string, unknown>;
  maxHeight?: number;
}

// info Mac右键菜单场景键枚举
export enum MacContextMenuKeys {
  Desktop = 'macDesktop',
  Dock = 'macDock',
  SystemDock = 'systemDock',
  Window = 'macWindow',
}

// info Mac右键菜单场景尺寸配置
export const MacContextMenuConfigs: Record<
  MacContextMenuKeys,
  { width: number; secwid: number }
> = {
  [MacContextMenuKeys.Desktop]: { width: 312, secwid: 200 },
  [MacContextMenuKeys.Dock]: { width: 200, secwid: 200 },
  [MacContextMenuKeys.SystemDock]: { width: 200, secwid: 200 },
  [MacContextMenuKeys.Window]: { width: 240, secwid: 200 },
};

// info 综合管理页面桌面右键菜单（裁剪后）
export const ManageDesktopMenus: MacMenuItem[] = [
  // info 查看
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
  // info 刷新
  { label: '刷新', action: MacContextActionKeys.Refresh },
  { label: '', type: 'hr' },
  // info 编码 CLI 子菜单，children 由桌面运行时按已安装工具动态注入，
  // info maxHeight 限制二级 CLI 列表滚动高度
  {
    label: '编码 CLI',
    children: [],
    maxHeight: 450,
  },
  { label: '', type: 'hr' },
  // info 乐享壁纸
  {
    label: '乐享壁纸',
    children: [
      { label: '上一壁纸', action: MacContextActionKeys.WallpaperPrev },
      { label: '播放/暂停', action: MacContextActionKeys.WallpaperPlayPause },
      { label: '下一壁纸', action: MacContextActionKeys.WallpaperNext },
    ],
  },
  // info 快捷栏位置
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
  // info 菜单栏位置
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
  // info 音频可视化
  {
    label: '音频可视化',
    children: [
      { label: '开启', action: MacContextActionKeys.AudioVisualizationOpen },
      { label: '关闭', action: MacContextActionKeys.AudioVisualizationClose },
    ],
  },
  // info 音频来源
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
  // info 可视化选择
  {
    label: '可视化选择',
    children: AudioVisualizationVariantOptions.map((opt) => ({
      label: opt.label,
      action: MacContextActionKeys.AudioVisualizationVariantChange,
      payload: opt.value,
    })),
  },
  { label: '', type: 'hr' },
  // info 壁纸纯享模式
  {
    label: '壁纸纯享模式',
    children: [
      { label: '开启', action: MacContextActionKeys.ControlOpen },
      { label: '关闭', action: MacContextActionKeys.ControlHidden },
    ],
  },
];
