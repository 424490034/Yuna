import React, { useCallback, useEffect, useMemo } from 'react';
import { Button, Switch } from 'antd';
import { Moon, Power, SettingTwo, Workbench } from '@icon-park/react';
import { Form } from '../../../../components/Form';
import { useApplicationSettings, DEFAULT_SETTINGS, isSameSettings } from './hooks/useApplicationSettings';
import { SettingRow } from './components/SettingRow';
import { RestartConfirmModal } from './components/RestartConfirmModal';
import {
  ActionBar,
  ActionHint,
  ErrorHint,
  LoadingHint,
  SectionTitle,
  SettingSelect,
  SubTitle,
  Title,
  Wrapper,
} from './styles';
import type { AppSettingsSnapshot } from '../../../../apis/appSettings';

/** 关闭按钮行为选项 */
const CLOSE_ACTION_OPTIONS = [
  { label: '最小化到托盘', value: 'tray' },
  { label: '退出应用', value: 'quit' },
];

/** 托盘图标主题选项 */
const TRAY_THEME_OPTIONS = [
  { label: '跟随系统', value: 'auto' },
  { label: '浅色图标', value: 'light' },
  { label: '深色图标', value: 'dark' },
];

/** 应用设置页面 */
export const ApplicationSettingsPage = () => {
  const [form] = Form.useForm<AppSettingsSnapshot>();
  const {
    saved,
    loading,
    loadError,
    saving,
    restartOpen,
    restarting,
    save,
    closeRestart,
    restart,
  } = useApplicationSettings();

  /** 当前表单值 */
  const watched = Form.useWatch([], form) as AppSettingsSnapshot | undefined;

  // info 读取完成后同步表单值
  useEffect(() => {
    if (saved) {
      form.setFieldsValue(saved);
    }
  }, [form, saved]);

  /** 合并后的当前值 */
  const current = useMemo(
    () => watched ?? saved ?? DEFAULT_SETTINGS,
    [saved, watched],
  );

  /** 是否存在未保存修改 */
  const dirty = useMemo(
    () => !isSameSettings(current, saved),
    [current, saved],
  );

  /** 提交表单 */
  const handleFinish = useCallback(
    (values: AppSettingsSnapshot) => {
      void save(values);
    },
    [save],
  );

  if (loading && !watched) {
    return <LoadingHint>正在加载应用设置...</LoadingHint>;
  }

  if (loadError) {
    return <ErrorHint>应用设置加载失败，请稍后重试</ErrorHint>;
  }

  return (
    <Form
      form={form}
      initialValues={DEFAULT_SETTINGS}
      shouldShowFooter={false}
      onFinish={handleFinish}
    >
      <Wrapper size={8} orientation="vertical">
        <Title>应用设置</Title>
        <SubTitle>
          管理应用启动、关闭、托盘图标、任务栏进度与硬件加速，所有更改保存后持久生效
        </SubTitle>

        <SectionTitle>启动与关闭</SectionTitle>
        <SettingRow icon={Power} label="开机自动启动" desc="登录系统后自动启动应用">
          <Form.Item name="openAtLogin" valuePropName="checked" noStyle>
            <Switch aria-label="开机自动启动" disabled={saving} />
          </Form.Item>
        </SettingRow>
        <SettingRow icon={Power} label="启动时最小化" desc="应用启动后直接最小化，不抢占当前窗口">
          <Form.Item name="startMinimized" valuePropName="checked" noStyle>
            <Switch aria-label="启动时最小化" disabled={saving} />
          </Form.Item>
        </SettingRow>
        <SettingRow icon={SettingTwo} label="关闭按钮行为" desc="点击主窗口关闭按钮时最小化到托盘或直接退出">
          <Form.Item name="closeAction" noStyle>
            <SettingSelect
              aria-label="关闭按钮行为"
              options={CLOSE_ACTION_OPTIONS}
              disabled={saving}
            />
          </Form.Item>
        </SettingRow>
        <SettingRow icon={SettingTwo} label="退出前确认" desc="退出应用前弹出确认提示，避免误关闭">
          <Form.Item name="confirmBeforeExit" valuePropName="checked" noStyle>
            <Switch aria-label="退出前确认" disabled={saving} />
          </Form.Item>
        </SettingRow>

        <SectionTitle>托盘与任务栏</SectionTitle>
        <SettingRow icon={Moon} label="托盘图标主题" desc="选择托盘图标的明暗样式，自动模式跟随系统">
          <Form.Item name="trayTheme" noStyle>
            <SettingSelect
              aria-label="托盘图标主题"
              options={TRAY_THEME_OPTIONS}
              disabled={saving}
            />
          </Form.Item>
        </SettingRow>
        <SettingRow icon={Workbench} label="托盘速度指示" desc="在托盘提示中显示当前下载与上传速度">
          <Form.Item name="traySpeedometer" valuePropName="checked" noStyle>
            <Switch aria-label="托盘速度指示" disabled={saving} />
          </Form.Item>
        </SettingRow>
        <SettingRow icon={Workbench} label="任务栏下载进度" desc="在任务栏图标上显示活动任务的整体下载进度">
          <Form.Item name="showProgressBar" valuePropName="checked" noStyle>
            <Switch aria-label="任务栏下载进度" disabled={saving} />
          </Form.Item>
        </SettingRow>

        <SectionTitle>性能</SectionTitle>
        <SettingRow icon={SettingTwo} label="硬件加速" desc="关闭后可降低部分显卡驱动导致的渲染异常，需要重启应用生效">
          <Form.Item name="hardwareAcceleration" valuePropName="checked" noStyle>
            <Switch aria-label="硬件加速" disabled={saving} />
          </Form.Item>
        </SettingRow>

        <ActionBar>
          <ActionHint>{dirty ? '有未保存的更改' : '所有更改已保存'}</ActionHint>
          <Button
            type="primary"
            htmlType="submit"
            loading={saving}
            disabled={!dirty}
          >
            保存设置
          </Button>
        </ActionBar>
      </Wrapper>

      <RestartConfirmModal
        open={restartOpen}
        loading={restarting}
        onCancel={closeRestart}
        onConfirm={() => void restart()}
      />
    </Form>
  );
};

export default ApplicationSettingsPage;
