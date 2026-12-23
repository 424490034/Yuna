// info 技能包导入弹窗（统一弹窗壳，沿用 codeCli 弹窗结构）
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Button, Checkbox, Radio } from 'antd';
import { useI18n } from '../../i18n';
import { settingsOverlayConfirm, SettingsOverlayModal } from './SettingsOverlayShells';
import styled from 'styled-components';
import { FontSize } from '../../vendor/renderer/packages/ide/src/styles/FontSize';

interface SkillPkgEntry {
  slug: string;
  name: string;
  description: string;
  relPath: string;
}

/** 脚本/命令/安装钩子命中项 */
interface SkillScriptFinding {
  path: string;
  kind: string;
  detail: string;
}

interface SkillImportDialogProps {
  open: boolean;
  shell: NonNullable<Window['yunaShell']> | null;
  containerEl?: HTMLElement | null;
  /** 拖拽预填来源：打开时自动选中该包（路径 + 是否 zip） */
  initialSource?: { path: string; isZip: boolean } | null;
  onClose: () => void;
  onImported: () => void;
}

const Row = styled.div`
  display: flex;
  gap: 8px;
  align-items: center;
  flex-wrap: wrap;
  margin-bottom: 12px;
`;
const PathText = styled.div`
  font-size: ${FontSize.XSmall};
  opacity: 0.8;
  word-break: break-all;
`;
const SectionTitle = styled.div`
  margin: 16px 0 8px;
  font-weight: 600;
`;
const SkillList = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
  max-height: 320px;
  overflow: auto;
`;
const SkillItem = styled.div`
  display: flex;
  gap: 10px;
  align-items: flex-start;
`;
const SkillMeta = styled.div`
  display: flex;
  flex-direction: column;
  gap: 2px;
`;
const SkillName = styled.div`
  font-weight: 500;
`;
const SkillDesc = styled.div`
  font-size: ${FontSize.XSmall};
  opacity: 0.8;
`;

async function callSettingsAction(shell: NonNullable<Window['yunaShell']>, action: string, payload: Record<string, unknown>) {
  const result = await shell.invoke('ide:settingsAction', { action, payload });
  return result as unknown as Record<string, unknown>;
}

// info 解析弹窗挂载容器：优先外部容器，其次窗口根节点，避免挂载到页面 body
function resolveModalContainer(containerEl?: HTMLElement | null): HTMLElement | false {
  return containerEl ?? document.getElementById('root') ?? false;
}

export function SkillImportDialog(props: SkillImportDialogProps) {
  const { open, shell, containerEl, initialSource, onClose, onImported } = props;
  const { t } = useI18n();
  const [source, setSource] = useState<'zip' | 'directory' | null>(null);
  const [path, setPath] = useState<string>('');
  const [skills, setSkills] = useState<SkillPkgEntry[]>([]);
  const [selected, setSelected] = useState<Record<string, boolean>>({});
  const [scope, setScope] = useState<'global' | 'workspace'>('global');
  const [inspecting, setInspecting] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // info 包内脚本/命令/安装钩子：需用户确认后才允许安装
  const [requiresApproval, setRequiresApproval] = useState(false);
  const [findings, setFindings] = useState<SkillScriptFinding[]>([]);
  useEffect(() => {
    if (!open) {
      setSource(null);
      setPath('');
      setSkills([]);
      setSelected({});
      setScope('global');
      setInspecting(false);
      setInstalling(false);
      setError(null);
      setRequiresApproval(false);
      setFindings([]);
    }
  }, [open]);

  // info 拖拽预填来源：打开且带 initialSource 时，自动选中并触发扫描
  useEffect(() => {
    if (open && initialSource?.path) {
      setSource(initialSource.isZip ? 'zip' : 'directory');
      setPath(initialSource.path);
      setSkills([]);
      setSelected({});
      setError(null);
      setRequiresApproval(false);
      setFindings([]);
    }
  }, [open, initialSource]);

  const pickZip = useCallback(async () => {
    if (!shell) return;
    try {
      const res = (await shell.invoke('term:pickPath', { kind: 'file', title: t('agentSettings.skillsImportPickZip') || 'Select ZIP file' })) as { path?: string; paths?: string[] } | undefined;
      const p = res?.path || (Array.isArray(res?.paths) ? res.paths[0] : '');
      if (!p) return;
      setSource('zip');
      setPath(p);
      setSkills([]);
      setSelected({});
      setError(null);
      setRequiresApproval(false);
      setFindings([]);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [shell, t]);

  const pickDir = useCallback(async () => {
    if (!shell) return;
    try {
      const res = (await shell.invoke('term:pickPath', { kind: 'directory', title: t('agentSettings.skillsImportPickFolder') || 'Select folder' })) as { path?: string; paths?: string[] } | undefined;
      const p = res?.path || (Array.isArray(res?.paths) ? res.paths[0] : '');
      if (!p) return;
      setSource('directory');
      setPath(p);
      setSkills([]);
      setSelected({});
      setError(null);
      setRequiresApproval(false);
      setFindings([]);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [shell, t]);

  const inspect = useCallback(async () => {
    if (!shell || !source || !path) return;
    setInspecting(true);
    setError(null);
    try {
      const res = await callSettingsAction(shell, 'settings:inspectSkillPackage', { source, path });
      if (res?.ok && Array.isArray(res.skills)) {
        setSkills(res.skills as SkillPkgEntry[]);
        const next: Record<string, boolean> = {};
        for (const s of res.skills as SkillPkgEntry[]) next[s.slug] = true;
        setSelected(next);
        setRequiresApproval(res.requiresApproval === true);
        setFindings(Array.isArray(res.findings) ? (res.findings as SkillScriptFinding[]) : []);
      } else {
        setError((res?.error as string) || 'inspect-failed');
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setInspecting(false);
    }
  }, [shell, source, path]);

  useEffect(() => {
    if (open && source && path && skills.length === 0 && !inspecting) {
      void inspect();
    }
  }, [open, source, path, skills.length, inspecting, inspect]);

  const selectedList = useMemo(() => skills.filter((s) => selected[s.slug]), [skills, selected]);
  const canInstall = selectedList.length > 0 && !installing && !inspecting;

  /** 弹窗关闭：安装进行中禁止 Esc/遮罩中途关闭 */
  const handleClose = useCallback(() => {
    if (!installing) {
      onClose();
    }
  }, [installing, onClose]);

  const doInstall = useCallback(async (overwrite = false, approveScripts = false): Promise<void> => {
    if (!shell || !source || !path || selectedList.length === 0) return;
    // info 含脚本/命令/安装钩子时先弹确认，用户同意后才把显式批准传给安装链
    if (requiresApproval && !approveScripts) {
      const list = findings.slice(0, 5).map((item) => item.path).join(', ');
      settingsOverlayConfirm({
        title: t('agentSettings.skillsImportScriptApprovalTitle') || 'Skill contains executable content',
        content:
          t('agentSettings.skillsImportScriptApprovalContent', { list }) ||
          `This package contains scripts, commands or install hooks: ${list}. Only continue if you trust the source.`,
        okText: t('common.confirm'),
        cancelText: t('common.cancel'),
        onOk: () => doInstall(overwrite, true),
      });
      return;
    }
    setInstalling(true);
    setError(null);
    try {
      const res = await callSettingsAction(shell, 'settings:installSkillPackage', {
        source,
        path,
        scope,
        skills: selectedList.map((s) => ({ slug: s.slug, relPath: s.relPath })),
        overwrite,
        approveScripts,
      });
      if (res?.ok) {
        onImported();
        onClose();
        return;
      }
      if (Array.isArray(res?.conflicts) && res.conflicts.length > 0 && !overwrite) {
        const conflictsList = res.conflicts as string[];
        settingsOverlayConfirm({
          title: t('agentSettings.skillsImportConflictTitle') || 'Skill already exists',
          content: t('agentSettings.skillsImportConflictContent', { list: conflictsList.join(', ') }) || `Overwrite these skills: ${conflictsList.join(', ')}?`,
          okText: t('common.confirm'),
          cancelText: t('common.cancel'),
          onOk: () => doInstall(true, approveScripts),
        });
        setInstalling(false);
        return;
      }
      setError((res?.error as string) || 'install-failed');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setInstalling(false);
    }
  }, [shell, source, path, selectedList, scope, requiresApproval, findings, onImported, onClose, t]);

  return (
    <SettingsOverlayModal
      open={open}
      title={t('agentSettings.skillsImportDialogTitle') || 'Import Skill'}
      onClose={handleClose}
      keyboard={!installing}
      maskClosable={!installing}
      closable={!installing}
      getContainer={resolveModalContainer(containerEl)}
      footer={[
        <Button key="cancel" onClick={onClose} disabled={installing}>
          {t('common.cancel')}
        </Button>,
        <Button key="install" type="primary" loading={installing} disabled={!canInstall} onClick={() => doInstall(false)}>
          {t('agentSettings.skillsInstall') || 'Install'}
        </Button>,
      ]}
    >
      <div>
        <SectionTitle>{t('agentSettings.skillsImportSource') || 'Source'}</SectionTitle>
        <Row>
          <Button onClick={pickZip}>{t('agentSettings.skillsImportPickZip') || 'Select ZIP file'}</Button>
          <Button onClick={pickDir}>{t('agentSettings.skillsImportPickFolder') || 'Select folder'}</Button>
        </Row>
        {path ? <PathText>{path}</PathText> : null}
        {source && path && skills.length === 0 && inspecting ? <div>{t('agentSettings.skillsImportInspecting') || 'Scanning...'}</div> : null}
        {skills.length > 0 ? (
          <>
            <SectionTitle>{t('agentSettings.skillsImportFound') || 'Skills found'}</SectionTitle>
            <SkillList>
              {skills.map((s) => (
                <SkillItem key={s.slug}>
                  <Checkbox checked={!!selected[s.slug]} onChange={(e) => setSelected((prev) => ({ ...prev, [s.slug]: e.target.checked }))} />
                  <SkillMeta>
                    <SkillName>{s.name}</SkillName>
                    <SkillDesc>{s.description || s.slug}</SkillDesc>
                  </SkillMeta>
                </SkillItem>
              ))}
            </SkillList>
            <SectionTitle>{t('agentSettings.skillsImportScope') || 'Install to'}</SectionTitle>
            <Radio.Group value={scope} onChange={(e) => setScope(e.target.value)}>
              <Radio value="global">{t('agentSettings.skillsImportScopeGlobal') || 'Global (~/.yuna/skills)'}</Radio>
              <Radio value="workspace">{t('agentSettings.skillsImportScopeWorkspace') || 'Workspace (.yuna/skills)'}</Radio>
            </Radio.Group>
          </>
        ) : null}
        {error ? <div className="ref-settings-b1a-import-error">{error}</div> : null}
      </div>
    </SettingsOverlayModal>
  );
}
