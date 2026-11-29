// info 编程 CLI 诊断对话框（诊断引擎驱动：运行进度 / 结论明细 / 一键修复）
// info 结论分五档：pass / warn（可自助修复）/ fail / skip（前置阻塞或不适配）/ error

import { useCallback, useMemo } from 'react';
import { Alert, Button, Space, Spin, Tag, Typography } from 'antd';

import type {
  DoctorAction,
  DoctorCheckId,
  DoctorCheckResult,
} from '../../../../../../../../../shared/types/doctor';
import { useI18n } from '../../../i18n';
import { useDiagnoseController } from '../../../hooks/codeCli/useDiagnoseController';
import { DiagnoseReportActions } from './DiagnoseReportActions';
import { CheckList, CheckMessage, EvidenceText, FixNoticeWrap } from './codeCliDiagnoseDialog.styles';
import { SettingsOverlayModal } from '../SettingsOverlayShells';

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
const STATUS_COLOR: Record<DoctorCheckResult['status'], string> = {
  pass: 'success',
  warn: 'warning',
  fail: 'error',
  skip: 'default',
  error: 'error',
};

// info 状态到文案 key 的映射
const STATUS_LABEL_KEY: Record<DoctorCheckResult['status'], string> = {
  pass: 'settings.codeCli.diagnose.status.pass',
  warn: 'settings.codeCli.diagnose.status.warn',
  fail: 'settings.codeCli.diagnose.status.fail',
  skip: 'settings.codeCli.diagnose.status.skip',
  error: 'settings.codeCli.diagnose.status.error',
};

// info 结论明细 key 构造（settings.codeCli.diagnose.detail.<id>.<variant>）
function detailKey(id: DoctorCheckId, variant: string): string {
  return `settings.codeCli.diagnose.detail.${id}.${variant}`;
}

// info 修复按钮文案 key 构造（settings.codeCli.diagnose.fix.<id>.<fixId>）
function fixKey(id: DoctorCheckId, fixId: string): string {
  return `settings.codeCli.diagnose.fix.${id}.${fixId}`;
}

// info 证据键到 i18n 模板的映射（未收录的键按原始 key=value 兜底）
const EVIDENCE_LABEL_KEY: Record<string, string> = {
  plugins: 'settings.codeCli.diagnose.evidence.plugins',
  pluginCount: 'settings.codeCli.diagnose.evidence.pluginCount',
  npxMcpCount: 'settings.codeCli.diagnose.evidence.npxMcpCount',
  source: 'settings.codeCli.diagnose.evidence.source',
};

/** 编程 CLI 诊断对话框 */
export function CodeCliDiagnoseDialog({ open, onClose, containerEl }: CodeCliDiagnoseDialogProps) {
  // info i18n 翻译函数
  const { t } = useI18n();
  // info 诊断控制器（运行 / 轮询 / 修复 / 取消）
  const { state, fixingId, fixNotice, error, run, fix, cancel } = useDiagnoseController(open);
  // info 是否运行中
  const running = state.status === 'running';
  // info 报告（completed 态才有）
  const report = state.status === 'completed' ? state.report : null;

  // info 关闭对话框：服务端诊断仍在跑时先取消，再关闭，避免后台空转
  const handleClose = useCallback(() => {
    if (state.status === 'running') void cancel();
    onClose();
  }, [state.status, cancel, onClose]);

  // info 结论按状态排序：fail 优先，其次 warn，最后 pass/skip/error（问题优先呈现）
  const orderedChecks = useMemo(() => {
    const weight: Record<DoctorCheckResult['status'], number> = { fail: 0, warn: 1, error: 2, skip: 3, pass: 4 };
    return [...(report?.results ?? [])].sort((a, b) => weight[a.status] - weight[b.status]);
  }, [report]);

  // info 修复反馈文案
  const fixNoticeText = useMemo(() => {
    if (!fixNotice) return null;
    if (fixNotice.kind === 'done') return t('settings.codeCli.diagnose.fix.done');
    if (fixNotice.kind === 'relaunch') return t('settings.codeCli.diagnose.fix.relaunch');
    if (fixNotice.kind === 'stale') return t('settings.codeCli.diagnose.fix.stale');
    return t('settings.codeCli.diagnose.fix.failed', { message: fixNotice.message ?? '' });
  }, [fixNotice, t]);

  return (
    <SettingsOverlayModal
      open={open}
      title={t('settings.codeCli.diagnose.title')}
      onClose={handleClose}
      width={720}
      getContainer={containerEl ?? undefined}
      footer={
        <div className="ref-builtin-tool-actions">
          {running ? (
            <Button onClick={() => void cancel()}>
              {t('settings.codeCli.diagnose.cancel')}
            </Button>
          ) : (
            <Button onClick={() => void run()}>
              {t('settings.codeCli.diagnose.rerun')}
            </Button>
          )}
          <Button type="primary" onClick={handleClose}>
            {t('settings.codeCli.diagnose.close')}
          </Button>
        </div>
      }
    >
      <Typography.Paragraph type="secondary">
        {t('settings.codeCli.diagnose.description')}
      </Typography.Paragraph>
      {report ? <DiagnoseReportActions runId={report.runId} /> : null}
      {running ? (
        <Space size="small">
          <Spin size="small" />
          <Typography.Text type="secondary">{t('settings.codeCli.diagnose.running')}</Typography.Text>
        </Space>
      ) : null}
      {fixNoticeText ? (
        <FixNoticeWrap>
          <Alert
            type={fixNotice?.kind === 'failed' ? 'error' : fixNotice?.kind === 'stale' ? 'warning' : 'success'}
            showIcon
            message={fixNoticeText}
          />
        </FixNoticeWrap>
      ) : null}
      {error ? (
        <Alert type="error" showIcon message={error} />
      ) : (
        <CheckList direction="vertical" size="middle">
          {orderedChecks.map((check) => (
            <DiagnoseCheckRow
              key={check.id}
              check={check}
              fixing={fixingId === check.id}
              anyFixing={fixingId !== null}
              onFix={fix}
            />
          ))}
        </CheckList>
      )}
    </SettingsOverlayModal>
  );
}

// info 证据明细行渲染（工具类证据合并为一行，其余按键映射模板）
function EvidenceRows({ check }: { check: DoctorCheckResult }) {
  // info i18n 翻译函数
  const { t } = useI18n();
  // info 未提供证据时不渲染
  if (!check.evidence?.length) return null;
  const tools = check.evidence.filter((item) => item.key === 'tool').map((item) => String(item.value));
  const rest = check.evidence.filter((item) => item.key !== 'tool');
  return (
    <>
      {tools.length > 0 ? (
        <EvidenceText type="secondary">
          {t('settings.codeCli.diagnose.affectedTools')}: {tools.join(', ')}
        </EvidenceText>
      ) : null}
      {rest.map((item) => {
        const labelKey = EVIDENCE_LABEL_KEY[item.key];
        return (
          <EvidenceText key={item.key} type="secondary">
            {labelKey
              ? t(labelKey, { [item.key]: String(item.value) } as Record<string, string>)
              : `${item.key}: ${item.value}`}
          </EvidenceText>
        );
      })}
    </>
  );
}

// info 单项检查展示行（状态 + 结论明细 + 证据 + 修复动作）
function DiagnoseCheckRow({
  check,
  fixing,
  anyFixing,
  onFix,
}: {
  check: DoctorCheckResult;
  // info 本检查的修复动作执行中（按钮 loading）
  fixing: boolean;
  // info 存在任意修复动作执行中（其余修复按钮禁用，避免并发修复）
  anyFixing: boolean;
  // info 修复动作回调（targeted 修复透传 target）
  onFix: (checkId: DoctorCheckId, fixId: string, target?: string) => Promise<void>;
}) {
  // info i18n 翻译函数
  const { t } = useI18n();
  // info 结论明细文案（按结论形态分流）
  const detailText = useMemo(() => {
    if (check.status === 'error') return check.message;
    if (check.status === 'skip' && 'skippedBy' in check) {
      return `${t(STATUS_LABEL_KEY.skip)}（${t(`settings.codeCli.diagnose.check.${check.skippedBy}`)}）`;
    }
    if ('detail' in check && check.detail) {
      return t(detailKey(check.id, check.detail.variant), check.detail.params as Record<string, string>);
    }
    return null;
  }, [check, t]);

  // info 修复动作列表（仅 warn/fail 结论携带，用 in 守卫收窄联合）
  const fixActions = ('actions' in check ? check.actions : []).filter(
    (action: DoctorAction) => action.kind === 'fix',
  );

  return (
    <div>
      <Space size="small" wrap>
        <Typography.Text strong>{t(`settings.codeCli.diagnose.check.${check.id}`)}</Typography.Text>
        <Tag color={STATUS_COLOR[check.status]}>{t(STATUS_LABEL_KEY[check.status])}</Tag>
        {fixActions.map((action) => (
          <Button
            key={action.kind === 'fix' ? `${action.fixId}:${action.target ?? ''}` : action.kind}
            size="small"
            loading={fixing}
            disabled={anyFixing && !fixing}
            onClick={() => {
              if (action.kind === 'fix') void onFix(check.id, action.fixId, action.target);
            }}
          >
            {action.kind === 'fix' ? t(fixKey(check.id, action.fixId)) : ''}
          </Button>
        ))}
      </Space>
      {detailText ? <CheckMessage>{detailText}</CheckMessage> : null}
      <EvidenceRows check={check} />
    </div>
  );
}
