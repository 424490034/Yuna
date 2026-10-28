// info 模型供应商数据源状态提示：加载中 / 加载失败（失败可重试）
import styled from 'styled-components';
import { Alert, Button, Spin } from 'antd';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';

// info 状态提示接口
export interface ProviderSourceNoticeProps {
  // info 数据源是否加载中
  loading: boolean;
  // info 数据源错误信息（null 表示无错误）
  error: string | null;
  // info 重试回调
  onRetry: () => void;
}

// info 加载中提示容器
const LoadingRow = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px 16px;
  margin-bottom: 12px;
  border-radius: 10px;
  font-size: ${FontSize.XSmall};
  color: ${Color.TextSecondary};
  background: ${Color.Background};
`;

// info 错误提示容器
const ErrorAlert = styled(Alert)`
  margin-bottom: 12px;
`;

/** 模型供应商数据源状态提示 */
export function ProviderSourceNotice({ loading, error, onRetry }: ProviderSourceNoticeProps) {
  // info 错误优先展示，重试期间按钮保持 loading 防止重复触发
  if (error) {
    return (
      <ErrorAlert
        type="error"
        showIcon
        message="模型供应商数据加载失败"
        description={error}
        action={
          <Button size="small" loading={loading} onClick={onRetry}>
            重试
          </Button>
        }
      />
    );
  }
  // info 首次加载阶段展示 loading，已有列表时由调用方决定是否展示
  if (loading) {
    return (
      <LoadingRow>
        <Spin size="small" />
        正在从 yuna 设置加载模型供应商…
      </LoadingRow>
    );
  }
  return null;
}
