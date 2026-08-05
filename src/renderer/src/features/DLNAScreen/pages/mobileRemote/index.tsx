import { XProvider } from '@ant-design/x';
import { useCallback, useMemo, useState } from 'react';
import { Button, Form, message, theme as antdTheme } from 'antd';
import { Input } from '../../../../components/Form/Input';
import {
  useDLNARemoteGetConfig,
} from '../../../../apis/dlna';
import { DeviceDrawer } from './components/DeviceDrawer';
import { DeviceSummary } from './components/DeviceSummary';
import { QuickActions } from './components/QuickActions';
import { RecordsDrawer } from './components/RecordsDrawer';
import { RemoteControlPanel } from './components/RemoteControlPanel';
import { RemoteTopBar } from './components/RemoteTopBar';
import { SharedFolderDrawer } from './components/SharedFolderDrawer';
import { UploadDrawer } from './components/UploadDrawer';
import { useRemoteActions } from './hooks/useRemoteActions';
import { useRemoteData } from './hooks/useRemoteData';
import { useRemoteSession } from './hooks/useRemoteSession';
import { Content, EntryCard, EntryDescription, EntryHeader, EntryTitle, MobileGlobalStyle, Page } from './styled';
import type { InitialRemoteSession, RemoteDrawerType, RemoteThemeMode } from './types';
import { formatExpiresText } from './utils/format';
import { CONNECTION_CODE_PATTERN, isRemoteSessionExpiredError } from './utils/session';
import { getRemotePalette } from './utils/theme';
import { TotpVerifyGate } from '../../../../components/TotpVerify/TotpVerifyGate';

/** 手机端 DLNA 遥控器页面 */
export const DLNAMobileRemotePage = () => {
  /** 当前页面主题 */
  const [remoteTheme, setRemoteTheme] = useState<RemoteThemeMode>('light');

  /** 连接中状态 */
  const [connecting, setConnecting] = useState(false);

  /** 遥控器业务数据 */
  const remoteData = useRemoteData();

  /** 获取远程配置请求 */
  const [, getRemoteConfig] = useDLNARemoteGetConfig();

  /** 遥控器数据方法 */
  const {
    clearRemoteData,
    refreshDevices,
    refreshPlayback,
    refreshUploads,
    refreshRemoteConfig,
    selectedDeviceLocation,
    setRemoteConfig,
  } = remoteData;

  /** 首次会话初始化后加载业务数据 */
  const handleInitialSession = useCallback(
    async (session: InitialRemoteSession) => {
      const nextSelected = await refreshDevices(session.accessToken, session.selectedDeviceLocation);
      await Promise.all([
        refreshUploads(session.accessToken),
        refreshPlayback(session.accessToken, nextSelected),
      ]);
      try {
        const configResponse = await getRemoteConfig({ data: { accessToken: session.accessToken } });
        setRemoteConfig(configResponse.data);
      } catch {
        // 配置获取失败不影响主流程
      }
    },
    [refreshDevices, refreshPlayback, refreshUploads, getRemoteConfig, setRemoteConfig],
  );

  /** 遥控器会话状态 */
  const remoteSession = useRemoteSession({
    clearRemoteData,
    onInitialSession: handleInitialSession,
  });

  /** 遥控器会话方法 */
  const {
    accessToken,
    canRenew,
    ensureSessionFresh,
    expiresAt,
    handleSessionInvalid,
    isSessionReady,
    loading,
    refreshSession,
    renewCount,
    connectByCode,
  } = remoteSession;

  /** 当前页面主题颜色 */
  const palette = useMemo(() => getRemotePalette(remoteTheme), [remoteTheme]);

  /** antd x 局部主题算法 */
  const algorithm = useMemo(
    () => (remoteTheme === 'dark' ? antdTheme.darkAlgorithm : antdTheme.defaultAlgorithm),
    [remoteTheme],
  );

  /** 令牌过期说明 */
  const expiresText = useMemo(() => formatExpiresText(expiresAt), [expiresAt]);

  /** 续期说明 */
  const renewText = useMemo(
    () => (canRenew ? `可自动续期 ${Math.max(0, 1 - renewCount)} 次` : '续期次数已用完'),
    [canRenew, renewCount],
  );

  /** 刷新全部遥控器状态 */
  const refreshAll = useCallback(
    async (token = accessToken, preferredDeviceLocation = selectedDeviceLocation) => {
      const freshToken = token === accessToken ? await ensureSessionFresh() : token;
      if (!freshToken) {
        return;
      }

      try {
        const session = await refreshSession(freshToken);
        if (!session) {
          return;
        }

        const nextSelected = await refreshDevices(
          freshToken,
          preferredDeviceLocation ?? selectedDeviceLocation,
        );
        await Promise.all([
          refreshUploads(freshToken),
          refreshPlayback(freshToken, nextSelected),
          refreshRemoteConfig(freshToken),
        ]);
      } catch (error) {
        if (isRemoteSessionExpiredError(error)) {
          handleSessionInvalid('会话已失效，请重新输入连接码');
          return;
        }

        message.error('刷新遥控器状态失败');
      }
    },
    [
      refreshDevices,
      refreshPlayback,
      refreshUploads,
      refreshRemoteConfig,
      selectedDeviceLocation,
      accessToken,
      ensureSessionFresh,
      handleSessionInvalid,
      refreshSession,
    ],
  );

  /** 遥控器操作集合 */
  const remoteActions = useRemoteActions({
    ensureSessionFresh,
    handleSessionInvalid,
    selectedDeviceLocation: remoteData.selectedDeviceLocation,
    fileInputRef: remoteData.fileInputRef,
    setSelectedDeviceLocation: remoteData.setSelectedDeviceLocation,
    setActiveDrawer: remoteData.setActiveDrawer,
    setUploadState: remoteData.setUploadState,
    setVolume: remoteData.setVolume,
    refreshDevices: remoteData.refreshDevices,
    refreshUploads: remoteData.refreshUploads,
    refreshPlayback: remoteData.refreshPlayback,
    refreshRemoteConfig: remoteData.refreshRemoteConfig,
    setSharedFolders: remoteData.setSharedFolders,
    setSharedFiles: remoteData.setSharedFiles,
    setSharedCurrentPath: remoteData.setSharedCurrentPath,
    setActiveSharedFolderId: remoteData.setActiveSharedFolderId,
    setSharedFolderLoading: remoteData.setSharedFolderLoading,
    sharedFolders: remoteData.sharedFolders,
    sharedFiles: remoteData.sharedFiles,
    sharedCurrentPath: remoteData.sharedCurrentPath,
    activeSharedFolderId: remoteData.activeSharedFolderId,
    sharedFolderLoading: remoteData.sharedFolderLoading,
  });

  /** 切换局部主题 */
  const handleThemeChange = useCallback((value: RemoteThemeMode) => {
    setRemoteTheme(value);
  }, []);

  /** 打开功能抽屉 */
  const handleOpenDrawer = useCallback(
    (drawerType: RemoteDrawerType) => {
      void remoteActions.handleOpenDrawer(drawerType);
    },
    [remoteActions],
  );

  /** 提交连接码 */
  const handleConnect = useCallback(
    async (values: { connectionCode: string }) => {
      const nextCode = values.connectionCode.trim();
      if (!CONNECTION_CODE_PATTERN.test(nextCode)) {
        message.warning('请输入 6 位数字连接码');
        return;
      }

      setConnecting(true);
      try {
        await connectByCode(nextCode);
      } finally {
        setConnecting(false);
      }
    },
    [connectByCode],
  );

  return (
    <TotpVerifyGate>
      <XProvider theme={{ algorithm }}>
        <Page $palette={palette}>
          <MobileGlobalStyle $palette={palette} />
          <RemoteTopBar
            palette={palette}
            expiresText={expiresText}
            isSessionReady={isSessionReady}
            remoteTheme={remoteTheme}
            onThemeChange={handleThemeChange}
          />
          <Content>
            {!isSessionReady ? (
              <EntryCard $palette={palette}>
                <EntryHeader>
                  <EntryTitle $palette={palette}>输入连接码</EntryTitle>
                  <EntryDescription $palette={palette}>请输入桌面端浮动卡片中的 6 位连接码完成连接。</EntryDescription>
                </EntryHeader>
                <Form
                  layout="vertical"
                  colon={false}
                  onFinish={handleConnect}
                  requiredMark={false}
                  style={{ width: '100%' }}
                  initialValues={{ connectionCode: '' }}
                >
                  <Form.Item
                    label="连接码"
                    name="connectionCode"
                    normalize={(value: string) => value.replace(/\D/g, '').slice(0, 6)}
                    rules={[{ required: true, message: '请输入连接码' }, { pattern: CONNECTION_CODE_PATTERN, message: '请输入 6 位数字连接码' }]}
                  >
                    <Input inputMode="numeric" maxLength={6} placeholder="123456" />
                  </Form.Item>
                  <Button block type="primary" htmlType="submit" loading={connecting || loading}>
                    连接
                  </Button>
                </Form>
              </EntryCard>
            ) : null}
            {isSessionReady ? (
              <>
                <DeviceSummary
                  palette={palette}
                  selectedDevice={remoteData.selectedDevice}
                  renewText={renewText}
                  loading={loading}
                  deviceLoading={remoteData.deviceLoading}
                  onRefresh={() => void refreshAll()}
                />
                <QuickActions isSessionReady={isSessionReady} onOpenDrawer={handleOpenDrawer} />
                <RemoteControlPanel
                  palette={palette}
                  selectedDevice={remoteData.selectedDevice}
                  selectedDeviceLocation={remoteData.selectedDeviceLocation}
                  playbackStatus={remoteData.playbackStatus}
                  playlistStatus={remoteData.playlistStatus}
                  volume={remoteData.volume}
                  controlLoading={remoteActions.controlLoading}
                  onSeekBackward={() => void remoteActions.handleSeekBackward()}
                  onPlay={() => void remoteActions.handlePlay()}
                  onPause={() => void remoteActions.handlePause()}
                  onSeekForward={() => void remoteActions.handleSeekForward()}
                  onStop={() => void remoteActions.handleStop()}
                  onPrev={() => void remoteActions.handlePrev()}
                  onNext={() => void remoteActions.handleNext()}
                  onVolumeChange={(value) => void remoteActions.handleVolumeChange(value)}
                />
              </>
            ) : null}
          </Content>
          <DeviceDrawer
            open={remoteData.activeDrawer === 'device'}
            deviceList={remoteData.deviceList}
            selectedDeviceLocation={remoteData.selectedDeviceLocation}
            deviceLoading={remoteData.deviceLoading}
            onClose={remoteActions.handleCloseDrawer}
            onRefresh={() => void remoteActions.handleOpenDrawer('device')}
            onSelectDevice={(deviceLocation) => void remoteActions.handleSelectDevice(deviceLocation)}
          />
          <UploadDrawer
            open={remoteData.activeDrawer === 'upload'}
            isSessionReady={isSessionReady}
            uploadState={remoteData.uploadState}
            fileInputRef={remoteData.fileInputRef}
            onClose={remoteActions.handleCloseDrawer}
            onSelectFile={() => void remoteActions.handleSelectFile()}
            onUploadFile={(event) => void remoteActions.handleUploadFile(event)}
            onOpenRecords={() => void remoteActions.handleOpenDrawer('records')}
          />
          <RecordsDrawer
            open={remoteData.activeDrawer === 'records'}
            records={remoteData.records}
            queryUploadsLoading={remoteData.queryUploadsLoading}
            castUploadLoading={remoteActions.castUploadLoading}
            deleteUploadLoading={remoteActions.deleteUploadLoading}
            openFileLoading={remoteActions.openFileLoading}
            remoteConfig={remoteData.remoteConfig}
            onClose={remoteActions.handleCloseDrawer}
            onRefresh={() => void remoteActions.handleOpenDrawer('records')}
            onCastRecord={(record) => void remoteActions.handleCastRecord(record)}
            onDeleteRecord={(record) => void remoteActions.handleDeleteRecord(record)}
            onOpenFile={(record) => void remoteActions.handleOpenFile(record)}
          />
          <SharedFolderDrawer
            open={remoteData.activeDrawer === 'sharedFolder'}
            sharedFolders={remoteData.sharedFolders}
            sharedFiles={remoteData.sharedFiles}
            sharedCurrentPath={remoteData.sharedCurrentPath}
            activeSharedFolderId={remoteData.activeSharedFolderId}
            sharedFolderLoading={remoteData.sharedFolderLoading}
            allowSystemOpen={remoteData.remoteConfig?.allowSystemOpen}
            supportPlaylistCast={remoteData.selectedDevice?.supportsPlaylist}
            onClose={remoteActions.handleCloseDrawer}
            onSwitchFolder={(folderId) => void remoteActions.handleSwitchSharedFolder(folderId)}
            onEnterSubPath={(subPath) => void remoteActions.handleEnterSharedSubPath(subPath)}
            onBreadcrumbClick={(index) => void remoteActions.handleSharedBreadcrumbClick(index)}
            onSearch={(keyword) => void remoteActions.handleSearchSharedFiles(keyword)}
            onCastFile={(file) => void remoteActions.handleCastSharedFile(file)}
            onCastFolderPlaylist={(folder) => void remoteActions.handleCastSharedFolderPlaylist(folder)}
            onOpenPreview={(file) => remoteActions.handleOpenSharedFilePreview(file)}
            onOpenFile={(file) => void remoteActions.handleOpenSharedFile(file)}
            onDownload={(file) => remoteActions.handleDownloadSharedFile(file)}
          />
        </Page>
      </XProvider>
    </TotpVerifyGate>
  );
};
