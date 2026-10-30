// info 编程 CLI 域诊断对话框（执行诊断 + 展示结论 + 失败工具明细）
// info 结论分三档：pass（正常）/ warn（可自助修复）/ fail（结论不可靠）

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Button, Space, Tag, Typography } from 'antd';

import type {
  CodeCliDoctorCheckResult,
  CodeCliDoctorReport,
  CodeCliDoctorStatus,
} from '../../../../../../../../../shared/types/codeCli';
import { useCodeCliDiagnose } from '../../../apis/codeCli';
import { useI18n } from '../../../i18n';
import { CheckList, CheckMessage } from './codeCliDiagnoseDialog.styles';
import { ThemeModal } from './dialogs/configEdit.styles';

// info 对话框入参
interface CodeCliDiagnoseDialogProps {
  // info 是否可见
  open: boolean;
  // info 关闭回调
  onClose: () => void;
  // info 弹窗挂载容器（挂到当前窗口容器内，避免被其他窗口遮挡）
  containerEl: HTMLElement | null;
}

// info 状态到 Tag 颜色的映射
const STATUS_COLOR: Record<CodeCliDoctorStatus, string> = {
  pass: 'success',
  warn: 'warning',
  fail: 'error',
};

// info 状态到文案 key 的映射
const STATUS_LABEL_KEY: Record<CodeCliDoctorStatus, string> = {
  pass: 'settings.codeCli.diagnose.status.pass',
  warn: 'settings.codeCli.diagnose.status.warn',
  fail: 'settings.codeCli.diagnose.status.fail',
};

// info 检查项到标题 key 的映射
const CHECK_TITLE_KEY: Record<CodeCliDoctorCheckResult['id'], string> = {
  'managed-tools': 'settings.codeCli.diagnose.check.managedTools',
  'claude-login': 'settings.codeCli.diagnose.check.claudeLogin',
};

/** 编程 CLI 域诊断对话框 */
export function CodeCliDiagnoseDialog({
  open,
  onClose,
  containerEl,
}: CodeCliDiagnoseDialogProps) {
  // info i18n 翻译函数
  const { t } = useI18n();
  // info 诊断请求句柄
  const [, runDiagnose] = useCodeCliDiagnose();
  // info 诊断结果
  const [report, setReport] = useState<CodeCliDoctorReport | null>(null);
  // info 请求进行中
  const [loading, setLoading] = useState(false);
  // info 请求失败消息
  const [error, setError] = useState<string | null>(null);

  // info 执行诊断（打开对话框时自动跑一次）
  const handleRun = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await runDiagnose();
      setReport((res?.data?.data ?? null) as CodeCliDoctorReport | null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [runDiagnose]);

  // info 对话框打开时自动执行一次诊断
  useEffect(() => {
    if (!open) return;
    void handleRun();
  }, [open, handleRun]);

  // info 结论按状态排序：fail 优先，其次 warn，最后 pass（问题优先呈现）
  const orderedChecks = useMemo(() => {
    const weight: Record<CodeCliDoctorStatus, number> = { fail: 0, warn: 1, pass: 2 };
    return [...(report?.checks ?? [])].sort(
      (a, b) => weight[a.status] - weight[b.status],
    );
  }, [report]);

  return (
    <ThemeModal
      open={open}
      title={t('settings.codeCli.diagnose.title')}
      onCancel={onClose}
      getContainer={containerEl ?? undefined}
      footer={[
        <Button key="rerun" onClick={handleRun} loading={loading}>
          {t('settings.codeCli.diagnose.rerun')}
        </Button>,
        <Button key="close" type="primary" onClick={onClose}>
          {t('settings.codeCli.diagnose.close')}
        </Button>,
      ]}
    >
      <Typography.Paragraph type="secondary">
        {t('settings.codeCli.diagnose.description')}
      </Typography.Paragraph>
      {error ? (
        <Alert type="error" showIcon message={error} />
      ) : (
        <CheckList direction="vertical" size="middle">
          {orderedChecks.map((check) => (
            <DiagnoseCheckRow key={check.id} check={check} />
          ))}
        </CheckList>
      )}
    </ThemeModal>
  );
}

// info 单项检查展示行
function DiagnoseCheckRow({ check }: { check: CodeCliDoctorCheckResult }) {
  // info i18n 翻译函数
  const { t } = useI18n();
  return (
    <div>
      <Space size="small" wrap>
        <Typography.Text strong>{t(CHECK_TITLE_KEY[check.id])}</Typography.Text>
        <Tag color={STATUS_COLOR[check.status]}>{t(STATUS_LABEL_KEY[check.status])}</Tag>
      </Space>
      <CheckMessage>{check.message}</CheckMessage>
      {check.tools && check.tools.length > 0 ? (
        <Typography.Text type="secondary">
          {t('settings.codeCli.diagnose.affectedTools')}: {check.tools.join(', ')}
        </Typography.Text>
      ) : null}
    </div>
  );
}
