// info GPT-SoVITS 可选配置抽屉：语速、空闲卸载与路径覆盖

import { useCallback, useEffect, useRef, useState } from 'react';
import { Button, Input, InputNumber, Switch } from 'antd';
import type { GptSovitsStatusPayload } from '../../../../../../../../../../shared/ide/gptsovits';
import { useYunaWindowPick } from '../../../../apis/filee';
import { useI18n } from '../../../../i18n';
import { SettingsOverlayDrawer } from '../../SettingsOverlayShells';

/** 可选配置抽屉入参 */
export interface GptSovitsOptionalDrawerProps {
  /** 是否打开 */
  open: boolean;
  /** 聚合状态 */
  status: GptSovitsStatusPayload | null;
  /** 保存配置 */
  onSave: (patch: Record<string, unknown>) => Promise<void>;
  /** 关闭抽屉 */
  onClose: () => void;
}

/**
 * GPT-SoVITS 可选配置抽屉
 */
export function GptSovitsOptionalDrawer(props: GptSovitsOptionalDrawerProps) {
  const { open, status, onSave, onClose } = props;
  const { t } = useI18n();
  const [, pick] = useYunaWindowPick();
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
  const [saving, setSaving] = useState(false);
  /** 本次打开是否已完成草稿初始化 */
  const initializedRef = useRef(false);
  /** 当前配置快照（可能尚未加载） */
  const settingsSnapshot = status?.settings;

  /** 打开抽屉后按首个可用配置回填草稿，避免覆盖正在编辑的值 */
  useEffect(() => {
    if (!open) {
      initializedRef.current = false;
      return;
    }
    if (initializedRef.current) return;
    const settings = settingsSnapshot;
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
    initializedRef.current = true;
  }, [open, settingsSnapshot]);

  /** 保存配置并关闭抽屉 */
  const handleSave = useCallback(async () => {
    setSaving(true);
    try {
      await onSave({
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
      onClose();
    } catch {
      // info 错误提示由控制器统一处理，抽屉保持打开便于修正
    } finally {
      setSaving(false);
    }
  }, [
    autoDownload,
    autoStart,
    baseURL,
    dataDir,
    downloadBase,
    engineDir,
    idle,
    logPath,
    onClose,
    onSave,
    pythonPath,
    repoPath,
    serverScript,
    speed,
  ]);

  /** 选择已安装的引擎目录 */
  const handlePickEngineDir = useCallback(() => {
    void pick({ data: { mode: 'open', kind: 'directory', title: t('settings.gptsovits.enginePickTitle') } })
      .then((picked) => {
        if (picked.data?.ok && picked.data.path) setEngineDir(picked.data.path);
      })
      .catch(() => undefined);
  }, [pick, t]);

  return (
    <SettingsOverlayDrawer
      open={open}
      title={t('settings.gptsovits.optionalTitle')}
      width={520}
      onClose={onClose}
    >
      <div className="ref-gptsovits-card">
        <p className="ref-settings-agent-card-desc">{t('settings.gptsovits.optionalDesc')}</p>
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
          <Button size="small" onClick={handlePickEngineDir}>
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
          <Button size="small" type="primary" loading={saving} onClick={() => void handleSave()}>
            {t('settings.gptsovits.saveConfig')}
          </Button>
          <Button size="small" disabled={saving} onClick={onClose}>
            {t('common.cancel')}
          </Button>
        </div>
      </div>
    </SettingsOverlayDrawer>
  );
}
