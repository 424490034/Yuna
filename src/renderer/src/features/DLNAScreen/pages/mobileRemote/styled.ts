import { Card } from 'antd';
import styled, { createGlobalStyle } from 'styled-components';
import { Color } from '../../../../styles/Color';
import { FontSize } from '../../../../styles/FontSize';
import { FontWeight } from '../../../../styles/FontWeight';
import type { RemoteThemePalette } from './types';

/** 手机端全局样式 */
export const MobileGlobalStyle = createGlobalStyle<{ $palette: RemoteThemePalette }>`
  body {
    margin: 0;
    background: ${(props) => props.$palette.page};
  }
`;

/** 页面容器 */
export const Page = styled.main<{ $palette: RemoteThemePalette }>`
  min-height: 100vh;
  background: ${(props) => props.$palette.page};
  color: ${(props) => props.$palette.text};
`;

/** 顶部状态栏 */
export const TopBar = styled.header<{ $palette: RemoteThemePalette }>`
  position: sticky;
  top: 0;
  z-index: 10;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  padding: 14px 16px;
  background: ${(props) => props.$palette.surface};
  border-bottom: 1px solid ${(props) => props.$palette.border};
`;

/** 标题组合 */
export const TitleGroup = styled.div`
  min-width: 0;
`;

/** 页面标题 */
export const PageTitle = styled.h1<{ $palette: RemoteThemePalette }>`
  margin: 0;
  color: ${(props) => props.$palette.text};
  font-size: ${FontSize.XLarge};
  font-weight: ${FontWeight.Bold};
`;

/** 页面副标题 */
export const PageSubTitle = styled.div<{ $palette: RemoteThemePalette }>`
  margin-top: 4px;
  color: ${(props) => props.$palette.secondary};
  font-size: ${FontSize.XSmall};
`;

/** 顶部操作区 */
export const TopActions = styled.div`
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 8px;
`;

/** 内容区 */
export const Content = styled.div`
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 14px;
`;

/** 连接入口卡片 */
export const EntryCard = styled(Card)<{ $palette: RemoteThemePalette }>`
  border-color: ${(props) => props.$palette.border};
  border-radius: 22px;
  background: ${(props) => props.$palette.surface};
  box-shadow: ${(props) => props.$palette.shadow};

  .ant-card-body {
    display: flex;
    flex-direction: column;
    gap: 14px;
    padding: 16px;
  }
`;

/** 连接入口标题 */
export const EntryHeader = styled.div`
  display: flex;
  flex-direction: column;
  gap: 6px;
`;

/** 连接入口标题文本 */
export const EntryTitle = styled.div<{ $palette: RemoteThemePalette }>`
  color: ${(props) => props.$palette.text};
  font-size: 18px;
  font-weight: ${FontWeight.Bold};
`;

/** 连接入口说明 */
export const EntryDescription = styled.div<{ $palette: RemoteThemePalette }>`
  color: ${(props) => props.$palette.secondary};
  font-size: ${FontSize.Small};
`;

/** 当前设备概览卡片 */
export const HeroCard = styled(Card)<{ $palette: RemoteThemePalette }>`
  border-color: ${(props) => props.$palette.border};
  border-radius: 22px;
  background: ${(props) => props.$palette.surface};
  box-shadow: ${(props) => props.$palette.shadow};

  .ant-card-body {
    display: flex;
    justify-content: space-between;
    gap: 12px;
    padding: 16px;
  }
`;

/** 当前设备信息 */
export const HeroMeta = styled.div`
  min-width: 0;
`;

/** 设备名称 */
export const DeviceName = styled.div<{ $palette: RemoteThemePalette }>`
  margin-top: 6px;
  color: ${(props) => props.$palette.text};
  font-size: 20px;
  font-weight: ${FontWeight.Bold};
`;

/** 次要文本 */
export const MutedText = styled.div<{ $palette: RemoteThemePalette }>`
  color: ${(props) => props.$palette.secondary};
  font-size: ${FontSize.Small};
  word-break: break-all;
`;

/** 标签行 */
export const TagRow = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 10px;
`;

/** 快捷操作区 */
export const QuickActions = styled.div`
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 10px;
`;

/** 遥控器外壳 */
export const RemoteShell = styled.section<{ $palette: RemoteThemePalette }>`
  display: flex;
  flex-direction: column;
  gap: 18px;
  padding: 20px;
  border: 1px solid ${(props) => props.$palette.border};
  border-radius: 32px;
  background: ${(props) => props.$palette.remoteBody};
  box-shadow: ${(props) => props.$palette.shadow};
`;

/** 遥控器头部 */
export const RemoteHeader = styled.div`
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
`;

/** 遥控器标题 */
export const RemoteTitle = styled.h2<{ $palette: RemoteThemePalette }>`
  margin: 0;
  color: ${(props) => props.$palette.text};
  font-size: 18px;
  font-weight: ${FontWeight.Bold};
`;

/** 状态文本 */
export const StatusText = styled.div<{ $palette: RemoteThemePalette }>`
  color: ${(props) => props.$palette.primary};
  font-size: ${FontSize.Small};
  font-weight: ${FontWeight.Medium};
`;

/** 遥控器按钮区 */
export const RemotePad = styled.div`
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
`;

/** 方向键区域 */
export const RemoteDpad = styled.div<{ $palette: RemoteThemePalette }>`
  display: grid;
  width: 232px;
  height: 232px;
  grid-template-columns: 1fr 88px 1fr;
  grid-template-rows: 1fr 88px 1fr;
  place-items: center;
  border-radius: 999px;
  background: ${(props) => props.$palette.surfaceMuted};
  box-shadow: inset 0 1px 0 ${(props) => (props.$palette.page === '#0f172a' ? 'rgba(255, 255, 255, 0.06)' : 'rgba(255, 255, 255, 0.12)')};
`;

/** 方向键按钮 */
export const RemoteDpadButton = styled.button<{ $palette: RemoteThemePalette; $area: 'up' | 'down' | 'left' | 'right' | 'center' }>`
  grid-area: ${(props) => {
    switch (props.$area) {
      case 'up':
        return '1 / 2 / 2 / 3';
      case 'down':
        return '3 / 2 / 4 / 3';
      case 'left':
        return '2 / 1 / 3 / 2';
      case 'right':
        return '2 / 3 / 3 / 4';
      default:
        return '2 / 2 / 3 / 3';
    }
  }};
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: ${(props) => (props.$area === 'center' ? '88px' : '64px')};
  height: ${(props) => (props.$area === 'center' ? '88px' : '64px')};
  padding: 0;
  border: 1px solid ${(props) => props.$palette.border};
  border-radius: 999px;
  background: ${(props) => (props.$area === 'center' ? props.$palette.primary : props.$palette.surface)};
  color: ${(props) => (props.$area === 'center' ? Color.White : props.$palette.text)};
  font-size: ${(props) => (props.$area === 'center' ? '34px' : '20px')};
  box-shadow: 0 12px 28px rgba(15, 23, 42, 0.16);
  transition: transform 0.18s ease, opacity 0.18s ease, background 0.18s ease;

  svg {
    display: block;
    color: inherit;
  }

  svg path {
    fill: currentColor;
    stroke: currentColor;
  }

  &:hover {
    background: ${(props) => (props.$area === 'center' ? props.$palette.primary : props.$palette.surfaceMuted)};
  }

  &:active {
    transform: scale(0.94);
  }

  &:disabled {
    opacity: 0.48;
  }
`;

/** 操作按钮组 */
export const RemoteActionRow = styled.div`
  display: flex;
  justify-content: center;
`;

/** 次级操作按钮 */
export const RemoteActionButton = styled.button<{ $palette: RemoteThemePalette }>`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 88px;
  height: 48px;
  padding: 0 18px;
  border: 1px solid ${(props) => props.$palette.border};
  border-radius: 999px;
  background: ${(props) => props.$palette.surface};
  color: ${(props) => props.$palette.text};
  font-size: ${FontSize.Small};
  box-shadow: 0 10px 22px rgba(15, 23, 42, 0.12);
  transition: transform 0.18s ease, opacity 0.18s ease, background 0.18s ease;

  &:hover {
    background: ${(props) => props.$palette.surfaceMuted};
  }

  &:active {
    transform: scale(0.96);
  }

  &:disabled {
    opacity: 0.48;
  }
`;

/** 音量区 */
export const VolumePanel = styled.div`
  display: flex;
  flex-direction: column;
  gap: 6px;
`;

/** 音量标签 */
export const VolumeLabel = styled.div<{ $palette: RemoteThemePalette }>`
  color: ${(props) => props.$palette.text};
  font-size: ${FontSize.Small};
  font-weight: ${FontWeight.Medium};
`;

/** 播放信息 */
export const PlaybackInfo = styled.div<{ $palette: RemoteThemePalette }>`
  padding: 12px;
  border-radius: 16px;
  background: ${(props) => props.$palette.surfaceMuted};
`;

/** 上传进度 */
export const UploadProgress = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
`;

/** 上传记录项 */
export const RecordItem = styled.div`
  display: flex;
  width: 100%;
  flex-direction: column;
  gap: 6px;
`;

/** 上传记录标题 */
export const RecordTitle = styled.div`
  color: ${Color.TextColor};
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.Bold};
  word-break: break-all;
`;
