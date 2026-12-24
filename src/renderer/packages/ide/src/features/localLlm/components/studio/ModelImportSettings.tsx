/**
 * 本地模型文件夹导入设置卡：选择外部目录 → 预览 → 硬链接或复制入库。
 */
import { useCallback, useState } from 'react';
import type { ReactElement } from 'react';
import { Button, Input, Select, message } from 'antd';
import { FolderOpenOutlined, ImportOutlined } from '@ant-design/icons';
import type { LocalLlmImportPreviewInfo } from '../../../../../../../../shared/localLlm/contracts';
import { localLlmApi } from '../../apis/localLlmApi';
import { formatBytes } from '../../utils/modelFormat';
import { CardTitle, FieldRow, FieldText, SettingsCard } from './settingsStyled';

// 本地模型导入卡
export function ModelImportSettings(): ReactElement {
  // 导入方式
  const [strategy, setStrategy] = useState<'hardlink' | 'copy'>('hardlink');
  // 手填目录
  const [dirDraft, setDirDraft] = useState('');
  // 预览
  const [preview, setPreview] = useState<LocalLlmImportPreviewInfo | null>(null);
  // 预览加载中
  const [previewing, setPreviewing] = useState(false);
  // 导入执行中
  const [applying, setApplying] = useState(false);

  // 预览目录：不传路径时弹出系统文件夹选择框
  const runPreview = useCallback(
    async (dir?: string) => {
      if (previewing) return;
      setPreviewing(true);
      try {
        const res = await localLlmApi.modelsImport({ mode: 'preview', ...(dir?.trim() ? { dir: dir.trim() } : {}) });
        if (res.canceled || !res.preview) {
          return;
        }
        setPreview(res.preview);
        setDirDraft(res.preview.sourceDir);
      } catch {
        message.error('无法读取该文件夹：请确认路径存在且第一层直接包含 .gguf 文件');
      } finally {
        setPreviewing(false);
      }
    },
    [previewing],
  );

  // 执行导入
  const runApply = useCallback(async () => {
    if (!preview || applying) return;
    setApplying(true);
    try {
      const res = await localLlmApi.modelsImport({
        mode: 'apply',
        dir: preview.sourceDir,
        strategy,
      });
      if (res.applied) {
        const r = res.applied;
        void message.success(`已入库 ${r.imported.length} 个文件（跳过 ${r.skipped.length} 个，失败 ${r.failed.length} 个）`);
        setPreview(null);
      }
    } catch {
      void message.error('导入失败，请检查磁盘空间与目录权限');
    } finally {
      setApplying(false);
    }
  }, [applying, preview, strategy]);

  return (
    <SettingsCard>
      <CardTitle>导入本地模型文件夹</CardTitle>
      <FieldRow>
        <FieldText>
          <strong>从已有文件夹接入模型</strong>
          <span>原文件不会被移动或修改；硬链接不占额外磁盘（跨盘自动改为复制）</span>
        </FieldText>
        <Select
          value={strategy}
          options={[
            { value: 'hardlink', label: '硬链接优先（推荐）' },
            { value: 'copy', label: '完整复制' },
          ]}
          onChange={(v: 'hardlink' | 'copy') => setStrategy(v)}
        />
      </FieldRow>
      <FieldRow>
        <Input
          placeholder="直接包含 .gguf 文件的文件夹路径"
          value={dirDraft}
          onChange={(e) => setDirDraft(e.target.value)}
        />
        <Button loading={previewing} disabled={previewing} onClick={() => void runPreview(dirDraft)}>
          预览路径
        </Button>
        <Button icon={<FolderOpenOutlined />} loading={previewing} disabled={previewing} onClick={() => void runPreview()}>
          选择文件夹
        </Button>
      </FieldRow>
      {preview ? (
        <>
          <FieldText>
            <strong>预览：{preview.files.length} 个 GGUF（共 {formatBytes(preview.totalBytes)}）</strong>
            <span>目标位置：{preview.targetDir} · {preview.canHardlink ? '同一磁盘，可硬链接' : '跨磁盘，将复制文件'}</span>
          </FieldText>
          {preview.files.map((f) => (
            <FieldRow key={f.name}>
              <span>{f.name}</span>
              <span>{formatBytes(f.sizeBytes)}</span>
            </FieldRow>
          ))}
          <div>
            <Button
              type="primary"
              icon={<ImportOutlined />}
              loading={applying}
              disabled={applying}
              onClick={() => void runApply()}
            >
              导入并扫描
            </Button>
          </div>
        </>
      ) : null}
    </SettingsCard>
  );
}
