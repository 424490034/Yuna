import type { MacMenuItem } from '../../providers/ContextMenuProvider';
import { MacContextActionKeys } from './contextMenuKeys';

/** 固定位置选项 */
export const KKOrbFixedPositionOptions = [
  { label: '任务栏', value: false },
  { label: '屏幕(可拖动)', value: true },
] as const;

export type KKOrbFixedPositionOption =
  (typeof KKOrbFixedPositionOptions)[number];

/** TTS 引擎选项 */
export const KKOrbVoiceEngineOptions = [
  { label: 'Edge TTS', value: 'edge' },
  { label: 'MiniMax', value: 'minimax' },
] as const;

/** 精灵球右键菜单 */
export const MacKKOrbMenus: MacMenuItem[] = [
  /** 语音开关 */
  {
    label: '语音',
    children: [
      {
        label: '开启语音',
        action: MacContextActionKeys.KKOrbVoiceToggle,
        payload: 'true',
      },
      {
        label: '关闭语音',
        action: MacContextActionKeys.KKOrbVoiceToggle,
        payload: 'false',
      },
      { label: '', type: 'hr' },
      ...KKOrbVoiceEngineOptions.map(
        (opt): MacMenuItem => ({
          label: opt.label,
          action: MacContextActionKeys.KKOrbVoiceEngineChange,
          payload: opt.value as string,
        }),
      ),
      { label: '', type: 'hr' },
      {
        label: '预生成语音缓存',
        action: MacContextActionKeys.KKOrbVoiceCacheGenerate,
      },
      {
        label: '清理语音缓存',
        action: MacContextActionKeys.KKOrbVoiceCacheClear,
      },
    ] as MacMenuItem[],
  },
  /** 截图 */
  {
    label: '截图',
    action: MacContextActionKeys.KKOrbScreenshot,
  },
  { label: '', type: 'hr' },
  /** 会话管理 */
  {
    label: '会话管理',
    children: [
      {
        label: '重置当前会话',
        action: MacContextActionKeys.KKOrbChatReset,
      },
    ],
  },
  /** 固定位置 */
  {
    label: '固定位置',
    children: KKOrbFixedPositionOptions.map(
      (opt): MacMenuItem => ({
        label: opt.label,
        action: MacContextActionKeys.KKOrbFixedPositionChange,
        payload: String(opt.value),
      }),
    ),
  },
];
