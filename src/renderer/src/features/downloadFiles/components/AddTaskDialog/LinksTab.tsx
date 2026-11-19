import { t } from '../../i18n';
import React, { useCallback, useMemo } from 'react';
import { Form, Input, Switch } from 'antd';
import { analyzeDownloadInput } from '../../../../../../shared/lib/download-source-input';
import { infoHashToMagnetUri } from '../../../../../../shared/schemas/magnet-input';
import type { SourceCorrection } from '../../../../../../shared/schemas/download-source';
import { useMessage } from '../../../../hooks/useMessage';
import { ClipboardLabel, ClipboardRow } from './styles';
import { DirectoryInput } from './DirectoryInput';
import { UrlDiagnostics } from './UrlDiagnostics';
import { UrlPreflightPanel } from './UrlPreflightPanel';
import { builtinInterpreters } from './inputParsers';
import type { InterpretResult } from './inputParsers';
import type { UrlPreflightEntry } from './preflightModel';
import type { LocalConflictChoice } from './submission';
import type { AddTaskFormValues } from './types';

/** 链接标签页属性 */
export interface LinksTabProps {
  /** 历史目录 */
  history: string[];
  /** 收藏目录 */
  favorites?: string[];
  /** 切换收藏 */
  onToggleFavorite?: (directory: string) => void;
  /** 收藏操作是否进行中 */
  toggleFavoriteBusy?: boolean;
  /** 是否禁用 */
  disabled?: boolean;
  /** 是否启用剪贴板自动填充 */
  autoFillClipboard: boolean;
  /** 切换剪贴板自动填充 */
  onAutoFillClipboardChange: (enabled: boolean) => void;
  /** 是否存在提交错误 */
  hasError?: boolean;
  /** 错误提示元素标识 */
  errorId?: string;
  /** 直链预检状态 */
  preflightEntries?: UrlPreflightEntry[];
  /** 修改最终文件名 */
  onPreflightFilenameChange?: (url: string, value: string) => void;
  /** 选择冲突处理方式 */
  onPreflightConflictAction?: (url: string, action: LocalConflictChoice) => void;
}

/** 空的预检回调 */
const noop = (): void => undefined;

/**
 * 在光标位置插入链接
 * @param existing 现有内容
 * @param pasted 粘贴内容
 * @param range 选区
 * @returns 合并后的内容
 */
const spliceUrls = (
  existing: string,
  pasted: string,
  range: { start: number; end: number },
): string => {
  if (range.start !== range.end) {
    return existing.slice(0, range.start) + pasted + existing.slice(range.end);
  }
  if (range.start < existing.length) {
    return existing.slice(0, range.start) + pasted + existing.slice(range.start);
  }
  const trimmed = existing.trim();
  return trimmed ? `${trimmed}\n${pasted}` : pasted;
};

/**
 * 链接标签页
 * @param props 标签页属性
 * @returns 链接标签页元素
 */
export const LinksTab: React.FC<LinksTabProps> = ({
  history,
  favorites = [],
  onToggleFavorite,
  toggleFavoriteBusy = false,
  disabled,
  autoFillClipboard,
  onAutoFillClipboardChange,
  hasError = false,
  errorId = 'dl-add-task-submission-error',
  preflightEntries = [],
  onPreflightFilenameChange = noop,
  onPreflightConflictAction = noop,
}: LinksTabProps) => {
  const form = Form.useFormInstance<AddTaskFormValues>();
  const message = useMessage();
  const urls = Form.useWatch('urls', form) ?? '';
  const lines = useMemo(() => analyzeDownloadInput(urls), [urls]);

  /** 应用修正建议 */
  const handleCorrect = useCallback(
    (line: { start: number; end: number }, correction: SourceCorrection) => {
      const current = String(form.getFieldValue('urls') ?? '');
      const next =
        current.slice(0, line.start) + correction.url + current.slice(line.end);
      form.setFieldsValue({ urls: next });
    },
    [form],
  );

  /** 写入解释结果 */
  const applyInterpretation = useCallback(
    (result: InterpretResult, range: { start: number; end: number }) => {
      const patch: Partial<AddTaskFormValues> = {};
      if (result.urls && result.urls.length > 0) {
        const existing = String(form.getFieldValue('urls') ?? '');
        patch.urls = spliceUrls(existing, result.urls.join('\n'), range);
      }
      const extraHeaders: string[] = [];
      for (const [name, value] of Object.entries(result.headers ?? {})) {
        switch (name.toLowerCase()) {
          case 'user-agent':
            patch.userAgent = value;
            break;
          case 'referer':
            patch.referer = value;
            break;
          case 'cookie':
            patch.cookie = value;
            break;
          case 'authorization':
            patch.authorization = value;
            break;
          default:
            extraHeaders.push(`${name}: ${value}`);
        }
      }
      if (extraHeaders.length > 0) {
        const existing = String(form.getFieldValue('headers') ?? '')
          .split(/\r?\n/)
          .map((line) => line.trim())
          .filter(Boolean);
        const names = new Set(
          existing.map((line) => line.split(':')[0].trim().toLowerCase()),
        );
        const appended = extraHeaders.filter(
          (line) => !names.has(line.split(':')[0].trim().toLowerCase()),
        );
        if (appended.length > 0) {
          patch.headers = [...existing, ...appended].join('\n');
        }
      }
      if (result.proxy) {
        patch.allProxy = result.proxy;
      }
      if (result.filename) {
        patch.filename = result.filename;
      }
      form.setFieldsValue(patch);
    },
    [form],
  );

  /** 粘贴时解析容器型输入 */
  const handlePaste = useCallback(
    (event: React.ClipboardEvent<HTMLTextAreaElement>) => {
      const text = event.clipboardData.getData('text');
      if (!text) {
        return;
      }
      const target = event.currentTarget;
      const range = { start: target.selectionStart, end: target.selectionEnd };
      // 整行裸 infoHash 才展开，避免破坏已有链接行的路径或查询
      if (infoHashToMagnetUri(text)) {
        const before = target.value.slice(0, range.start).split('\n').at(-1);
        const after = target.value.slice(range.end).split('\n')[0];
        if (`${before}${after}`.trim()) {
          return;
        }
      }
      for (const interpreter of builtinInterpreters) {
        const result = interpreter.tryInterpret(text);
        if (!result) {
          continue;
        }
        if (result.rejected) {
          if (result.userNotice) {
            message.warning(result.userNotice.message);
          }
          return;
        }
        // 仅链接结果交给原生粘贴，保留选区语义与无效行
        const hasSideEffects =
          result.switchToTab !== undefined ||
          result.magnetUri !== undefined ||
          result.headers !== undefined ||
          result.proxy !== undefined ||
          result.filename !== undefined ||
          result.userNotice !== undefined;
        if (!hasSideEffects) {
          return;
        }
        event.preventDefault();
        applyInterpretation(result, range);
        if (result.userNotice) {
          if (result.userNotice.kind === 'warn') {
            message.warning(result.userNotice.message);
          } else {
            message.info(result.userNotice.message);
          }
        }
        return;
      }
    },
    [applyInterpretation, message],
  );

  return (
    <>
      <ClipboardRow>
        <ClipboardLabel htmlFor="dl-add-task-autofill-clipboard">
          {t("Autofill from clipboard")}
        </ClipboardLabel>
        <Switch
          id="dl-add-task-autofill-clipboard"
          size="small"
          checked={autoFillClipboard}
          disabled={disabled}
          aria-label={t("Autofill from clipboard")}
          onChange={onAutoFillClipboardChange}
        />
      </ClipboardRow>
      <Form.Item name="urls" label={t("Link")}>
        <Input.TextArea
          rows={5}
          autoFocus
          disabled={disabled}
          onPaste={handlePaste}
          aria-invalid={hasError ? true : undefined}
          aria-describedby={hasError ? errorId : undefined}
          placeholder={t("One link per line; supports URLs, magnet links, cURL and JSON")}
        />
      </Form.Item>
      <UrlDiagnostics
        lines={lines}
        disabled={disabled}
        onCorrect={handleCorrect}
      />
      <UrlPreflightPanel
        entries={preflightEntries}
        disabled={disabled}
        onFilenameChange={onPreflightFilenameChange}
        onConflictAction={onPreflightConflictAction}
      />
      <Form.Item name="dir" label={t("Save to")}>
        <DirectoryInput
          placeholder={t("Select folder...")}
          history={history}
          favorites={favorites}
          onToggleFavorite={onToggleFavorite}
          toggleFavoriteBusy={toggleFavoriteBusy}
        />
      </Form.Item>
    </>
  );
};
