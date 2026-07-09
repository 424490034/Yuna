import { Badge, Segmented } from 'antd';
import { PageSubTitle, PageTitle, TitleGroup, TopActions, TopBar } from '../styled';
import type { RemoteThemeMode, RemoteThemePalette } from '../types';

/** 顶部栏属性 */
type RemoteTopBarProps = {
  palette: RemoteThemePalette;
  expiresText: string;
  isSessionReady: boolean;
  remoteTheme: RemoteThemeMode;
  onThemeChange: (value: RemoteThemeMode) => void;
};

/** 手机遥控器顶部栏 */
export const RemoteTopBar = ({
  palette,
  expiresText,
  isSessionReady,
  remoteTheme,
  onThemeChange,
}: RemoteTopBarProps) => (
  <TopBar $palette={palette}>
    <TitleGroup>
      <PageTitle $palette={palette}>DLNA 手机遥控器</PageTitle>
      <PageSubTitle $palette={palette}>{expiresText}</PageSubTitle>
    </TitleGroup>
    <TopActions>
      <Segmented<RemoteThemeMode>
        size="small"
        value={remoteTheme}
        options={[
          { label: '亮色', value: 'light' },
          { label: '暗色', value: 'dark' },
        ]}
        onChange={onThemeChange}
      />
      <Badge status={isSessionReady ? 'success' : 'warning'} text={isSessionReady ? '已连接' : '待连接'} />
    </TopActions>
  </TopBar>
);
