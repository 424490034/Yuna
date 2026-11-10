// info GPT-SoVITS 可选配置：语速、空闲卸载与路径覆盖

import { useCallback, useEffect, useState } from 'react';
import { Button, Input, InputNumber, Switch } from 'antd';
import type { GptSovitsStatusPayload } from '../../../../../../../../../../shared/ide/gptsovits';
import { useYunaWindowPick } from '../../../../apis/filee';
import { useI18n } from '../../../../i18n';

/** 可选配置入参 */
export interface GptSovitsOptionalConfigProps {
  /** 聚合状态 */
  status: GptSovitsStatusPayload | null;
  /** 当前动作 */
  busy: string;
  /** 保存配置 */
  onSave: (patch: Record<string, unknown>) => void;
}

/**
 * GPT-SoVITS 可选配置折叠区
 */
export function GptSovitsOptionalConfig(props: GptSovitsOptionalConfigProps) {
  const { status, busy, onSave } = props;
  const { t } = useI18n();
  const [, pick] = useYunaWindowPick();
  const [open, setOpen] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [idle, setIdle] = useState(600);
  const [autoStart, setAutoStart] = useState(true);
  const [autoDownload, setAutoDownload] = useState(false);
  const [baseURL, setBaseURL] = useState('');
  const [engineDir, setEngineDir] = useState('');
  const [dataDir, setDataDir] = useState('');
  const [downloadBase, setDownloadBase] = useState('');
  const [logPath, setLogPath] = useState('');
  const [pythonPath, setPythonPath] = useState('');
  const [serverScript, setServerScript] = useState('');
  const [repoPath, setRepoPath] = useState('');

  /** 状态变化时回填 */
  useEffect(() => {
    const settings = status?.settings;
    if (!settings) return;
    setSpeed(settings.speed);
    setIdle(settings.idleUnloadSec);
    setAutoStart(settings.autoStart);
    setAutoDownload(settings.autoDownload);
    setBaseURL(settings.baseURL);
    setEngineDir(settings.engineDir);
    setDataDir(settings.dataDir);
    setDownloadBase(settings.downloadBase);
    setLogPath(settings.logPath);
    setPythonPath(settings.pythonPath);
    setServerScript(settings.serverScript);
    setRepoPath(settings.repoPath);
  }, [status?.settings]);

  /** 保存配置 */
  const handleSave = useCallback(() => {
    onSave({
      speed,
      idleUnloadSec: idle,
      autoStart,
      autoDownload,
      baseURL,
      engineDir,
      dataDir,
      downloadBase,
      logPath,
      pythonPath,
      serverScript,
      repoPath,
    });
  }, [
    autoDownload,
    autoStart,
    baseURL,
    dataDir,
    downloadBase,
    engineDir,
    idle,
    logPath,
    onSave,
    pythonPath,
    repoPath,
    serverScript,
    speed,
  ]);

  return (
    <section className="ref-settings-agent-card ref-gptsovits-card">
      <div className="ref-gptsovits-card-head">
        <div className="ref-settings-agent-card-title">{t('settings.gptsovits.optionalTitle')}</div>
        <Button size="small" onClick={() => setOpen((prev) => !prev)}>
          {open ? t('settings.gptsovits.optionalCollapse') : t('settings.gptsovits.optionalExpand')}
        </Button>
      </div>
      <p className="ref-settings-agent-card-desc">{t('settings.gptsovits.optionalDesc')}</p>
      {open ? (
        <>
          <div className="ref-gptsovits-grid">
            <label className="ref-gptsovits-field">
              <span className="ref-settings-git-label">{t('settings.gptsovits.speed')}</span>
              <InputNumber min={0.5} max={2} step={0.05} value={speed} onChange={(value) => setSpeed(value ?? 1)} />
            </label>
            <label className="ref-gptsovits-field">
              <span className="ref-settings-git-label">{t('settings.gptsovits.idleUnload')}</span>
              <InputNumber min={0} max={86400} value={idle} onChange={(value) => setIdle(value ?? 600)} />
            </label>
          </div>
          <div className="ref-gptsovits-grid">
            <label className="ref-gptsovits-field">
              <span className="ref-settings-git-label">{t('settings.gptsovits.autoStart')}</span>
              <Switch size="small" checked={autoStart} onChange={setAutoStart} />
            </label>
            <label className="ref-gptsovits-field">
              <span className="ref-settings-git-label">{t('settings.gptsovits.autoDownload')}</span>
              <Switch size="small" checked={autoDownload} onChange={setAutoDownload} />
            </label>
          </div>
          <label className="ref-gptsovits-field">
            <span className="ref-settings-git-label">{t('settings.gptsovits.baseURL')}</span>
            <Input value={baseURL} onChange={(event) => setBaseURL(event.target.value)} />
          </label>
          <div className="ref-gptsovits-field">
            <span className="ref-settings-git-label">{t('settings.gptsovits.engineDir')}</span>
            <Input value={engineDir} onChange={(event) => setEngineDir(event.target.value)} />
            <Button
              size="small"
              onClick={() => {
                void pick({ data: { mode: 'open', kind: 'directory', title: t('settings.gptsovits.enginePickTitle') } })
                  .then((picked) => {
                    if (picked.data?.ok && picked.data.path) setEngineDir(picked.data.path);
                  })
                  .catch(() => undefined);
              }}
            >
              {t('settings.gptsovits.engineUseDir')}
            </Button>
          </div>
          <label className="ref-gptsovits-field">
            <span className="ref-settings-git-label">{t('settings.gptsovits.dataDir')}</span>
            <Input value={dataDir} onChange={(event) => setDataDir(event.target.value)} />
          </label>
          <label className="ref-gptsovits-field">
            <span className="ref-settings-git-label">{t('settings.gptsovits.downloadBase')}</span>
            <Input value={downloadBase} onChange={(event) => setDownloadBase(event.target.value)} />
          </label>
          <label className="ref-gptsovits-field">
            <span className="ref-settings-git-label">{t('settings.gptsovits.logPath')}</span>
            <Input value={logPath} onChange={(event) => setLogPath(event.target.value)} />
          </label>
          <label className="ref-gptsovits-field">
            <span className="ref-settings-git-label">{t('settings.gptsovits.pythonPath')}</span>
            <Input value={pythonPath} onChange={(event) => setPythonPath(event.target.value)} />
          </label>
          <label className="ref-gptsovits-field">
            <span className="ref-settings-git-label">{t('settings.gptsovits.serverScript')}</span>
            <Input value={serverScript} onChange={(event) => setServerScript(event.target.value)} />
          </label>
          <label className="ref-gptsovits-field">
            <span className="ref-settings-git-label">{t('settings.gptsovits.repoPath')}</span>
            <Input value={repoPath} onChange={(event) => setRepoPath(event.target.value)} />
          </label>
          <div className="ref-gptsovits-actions">
            <Button size="small" type="primary" loading={busy === 'config-save'} onClick={handleSave}>
              {t('settings.gptsovits.saveConfig')}
            </Button>
          </div>
        </>
      ) : null}
    </section>
  );
}
