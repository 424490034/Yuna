import { Color } from '../../../../../styles/Color';
import type { RemoteThemeMode, RemoteThemePalette } from '../types';

/** 获取局部主题颜色 */
export const getRemotePalette = (mode: RemoteThemeMode): RemoteThemePalette => {
  if (mode === 'dark') {
    return {
      page: '#0f172a',
      surface: '#172033',
      surfaceMuted: '#202b42',
      text: '#f8fafc',
      secondary: '#94a3b8',
      border: 'rgba(148, 163, 184, 0.24)',
      primary: '#60a5fa',
      primarySoft: 'rgba(96, 165, 250, 0.16)',
      remoteBody: '#111827',
      shadow: '0 24px 60px rgba(0, 0, 0, 0.42)',
    };
  }

  return {
    page: '#eef4ff',
    surface: Color.White,
    surfaceMuted: '#f5f8ff',
    text: Color.TextColor,
    secondary: Color.TextSecondary,
    border: Color.BorderPrimary,
    primary: Color.Primary,
    primarySoft: Color.PrimaryLight,
    remoteBody: '#f8fbff',
    shadow: '0 22px 48px rgba(44, 104, 255, 0.14)',
  };
};
