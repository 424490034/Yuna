// info 版本状态卡进度行与错误提示行子组件（从 versionCard.parts.tsx 按展示行职责拆出）
import { Progress } from 'antd';
import { ExclamationCircleOutlined } from '@ant-design/icons';
import { useI18n } from '../../../i18n';
import { ErrorRow, InstallingRow, InstallingText, ViewDetail } from './versionCard.styles';

// info 进度行入参
interface ProgressRowProps {
  // info 进度百分比
  percent: number;
  // info 进度条状态（active/success）
  status: 'active' | 'success';
  // info 是否隐藏百分比数字
  hideInfo?: boolean;
  // info 提示文案
  text: string;
}

// info 进度提示行（进度条 + 文案纵向排列）
export function ProgressRow({ percent, status, hideInfo, text }: ProgressRowProps) {
  return (
    <InstallingRow>
      <Progress percent={percent} status={status} showInfo={!hideInfo} size="small" />
      <InstallingText>{text}</InstallingText>
    </InstallingRow>
  );
}

// info 错误提示行入参
interface ErrorRowViewProps {
  // info 错误信息
  error: string;
  // info 查看完整详情回调
  onShowError: (() => void) | undefined;
}

// info 安装失败提示行（点击打开完整错误详情）
export function ErrorRowView({ error, onShowError }: ErrorRowViewProps) {
  // info 组件可见文案
  const { t } = useI18n();

  return (
    <ErrorRow onClick={onShowError} title={t('settings.codeCli.version.errorRowTitle')}>
      <ExclamationCircleOutlined /> {t('settings.codeCli.version.installFailed', { error })}
      <ViewDetail>{t('settings.codeCli.version.viewDetail')}</ViewDetail>
    </ErrorRow>
  );
}
