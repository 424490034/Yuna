// info 诊断报告导出动作：复制脱敏报告 / 落盘诊断包（均带 loading）

import { useCallback, useMemo, useState } from 'react';
import { Alert, Button, Space } from 'antd';

import { useDoctorExport, useDoctorReport } from '../../../apis/doctor';
import { useI18n } from '../../../i18n';

// info 导出反馈
type ReportNotice =
  | { readonly kind: 'copied' }
  | { readonly kind: 'exported'; readonly path: string }
  | { readonly kind: 'missing' }
  | { readonly kind: 'failed'; readonly message: string };

interface DiagnoseReportActionsProps {
  // info 当前完成的诊断运行
  readonly runId: string;
}

/** 诊断报告导出动作条 */
export function DiagnoseReportActions({ runId }: DiagnoseReportActionsProps) {
  // info i18n 翻译函数
  const { t } = useI18n();
  // info 报告复制通道与诊断包导出通道
  const [, fetchReport] = useDoctorReport();
  const [, exportBundle] = useDoctorExport();
  // info 复制/导出进行态（按钮 loading）
  const [copying, setCopying] = useState(false);
  const [exporting, setExporting] = useState(false);
  // info 最近一次导出反馈
  const [notice, setNotice] = useState<ReportNotice | null>(null);

  // info 复制报告：先取主进程脱敏文本，再写剪贴板
  const copy = useCallback(async () => {
    setCopying(true);
    setNotice(null);
    try {
      const response = await fetchReport({ data: { runId } });
      const result = response?.data?.data;
      if (!result || result.status !== 'ok') {
        setNotice({ kind: 'missing' });
        return;
      }
      await navigator.clipboard.writeText(result.text);
      setNotice({ kind: 'copied' });
    } catch (error) {
      setNotice({ kind: 'failed', message: error instanceof Error ? error.message : String(error) });
    } finally {
      setCopying(false);
    }
  }, [fetchReport, runId]);

  // info 导出诊断包：主进程复用调试包归档并回传路径
  const exportPackage = useCallback(async () => {
    setExporting(true);
    setNotice(null);
    try {
      const response = await exportBundle({ data: { runId } });
      const result = response?.data?.data;
      if (!result) {
        setNotice({ kind: 'missing' });
        return;
      }
      if (result.status === 'exported') {
        setNotice({ kind: 'exported', path: result.path });
        return;
      }
      if (result.status === 'failed') {
        setNotice({ kind: 'failed', message: result.message });
        return;
      }
      setNotice({ kind: 'missing' });
    } catch (error) {
      setNotice({ kind: 'failed', message: error instanceof Error ? error.message : String(error) });
    } finally {
      setExporting(false);
    }
  }, [exportBundle, runId]);

  // info 反馈文案
  const noticeText = useMemo(() => {
    if (!notice) return null;
    if (notice.kind === 'copied') return t('settings.codeCli.diagnose.report.copied');
    if (notice.kind === 'exported') return t('settings.codeCli.diagnose.report.exported', { path: notice.path });
    if (notice.kind === 'missing') return t('settings.codeCli.diagnose.report.missing');
    return t('settings.codeCli.diagnose.report.failed', { message: notice.message });
  }, [notice, t]);

  return (
    <Space direction="vertical" size="small">
      <Space size="small" wrap>
        <Button size="small" loading={copying} disabled={exporting} onClick={() => void copy()}>
          {t('settings.codeCli.diagnose.report.copy')}
        </Button>
        <Button size="small" loading={exporting} disabled={copying} onClick={() => void exportPackage()}>
          {t('settings.codeCli.diagnose.report.export')}
        </Button>
      </Space>
      {noticeText ? (
        <Alert
          type={notice?.kind === 'failed' ? 'error' : notice?.kind === 'missing' ? 'warning' : 'success'}
          showIcon
          message={noticeText}
        />
      ) : null}
    </Space>
  );
}
