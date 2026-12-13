// info 设置面板：连接/重载、会话默认、外观与浮层、站点建议词、快捷指令管理
import { Pencil, Play, Plus, Trash2 } from 'lucide-react';
import type { ReactNode } from 'react';
import { useState } from 'react';
import type { PanelSettings, PanelSuggestions, Shortcut } from './types';
import { scheduleCaption } from './schedule';
import { DEFAULT_SUGGESTIONS, sortShortcuts, type Stored } from './storage';
import { Segmented, Sheet, Toggle } from './ui';

/** 分区容器 */
function Section(props: { title: string; children: ReactNode }): ReactNode {
  return (
    <section className="relay-set-card">
      <h3 className="relay-set-title">{props.title}</h3>
      {props.children}
    </section>
  );
}

/** 开关行 */
function ToggleRow(props: { label: string; hint?: string; checked: boolean; disabled?: boolean; onChange(next: boolean): void }): ReactNode {
  return (
    <div className={`relay-set-row${props.disabled ? ' is-off' : ''}`}>
      <span className="relay-set-row-copy">
        <span>{props.label}</span>
        {props.hint !== undefined ? <span className="relay-set-hint">{props.hint}</span> : null}
      </span>
      <Toggle checked={props.checked} label={props.label} disabled={props.disabled} onChange={props.disabled ? () => undefined : props.onChange} />
    </div>
  );
}

/** 连接与重载分区 */
function Connection(props: {
  connected: boolean;
  workspace: string;
  modelCount: number;
  onReload(): void;
  onRefreshModels(): void;
}): ReactNode {
  return (
    <Section title="连接">
      <div className="relay-set-status">
        <span className={`relay-status-dot${props.connected ? ' is-on' : ''}`} />
        <span>{props.connected ? '已连接' : '正在连接…'}</span>
      </div>
      <div className="relay-set-row">
        <span className="relay-set-row-copy">
          <span>工作区</span>
          <span className="relay-set-hint relay-mono">{props.workspace || '未建立会话'}</span>
        </span>
      </div>
      <div className="relay-set-row">
        <span>可用模型</span>
        <span className="relay-mono">{props.modelCount}</span>
      </div>
      <div className="relay-set-actions">
        <button type="button" className="relay-button" onClick={props.onRefreshModels}>
          刷新模型
        </button>
        <button type="button" className="relay-button" onClick={props.onReload}>
          重载扩展
        </button>
      </div>
    </Section>
  );
}

/** 站点建议词分区 */
function Suggestions(props: { suggestions: Stored<PanelSuggestions>; activeHost: string }): ReactNode {
  const { value, set } = props.suggestions;
  const hosts = Object.keys(value).sort();
  const [host, setHost] = useState('');
  /** 新增站点建议词 */
  const add = (name: string): void => {
    const key = name.trim().toLowerCase();
    if (key === '' || key in value) {
      return;
    }
    set({ ...value, [key]: [...DEFAULT_SUGGESTIONS] });
    setHost('');
  };
  /** 更新某站点的提示词 */
  const update = (name: string, text: string): void => {
    const prompts = text
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line !== '');
    set({ ...value, [name]: prompts.length === 0 ? [...DEFAULT_SUGGESTIONS] : prompts });
  };
  /** 删除某站点 */
  const remove = (name: string): void => {
    const next = { ...value };
    delete next[name];
    set(next);
  };
  return (
    <Section title="站点建议词">
      <p className="relay-set-note">新会话时为该站点展示的起始提示词，每行一条，前三条展示。</p>
      {hosts.map((name) => (
        <div key={name} className="relay-suggest">
          <div className="relay-suggest-head">
            <span className="relay-mono">{name}</span>
            <button type="button" className="relay-icon-btn" aria-label={`删除 ${name} 的建议词`} title="删除" onClick={() => remove(name)}>
              <Trash2 size={13} />
            </button>
          </div>
          <textarea
            className="relay-field"
            rows={3}
            defaultValue={value[name].join('\n')}
            aria-label={`${name} 的建议词`}
            onBlur={(event) => update(name, event.target.value)}
          />
        </div>
      ))}
      <div className="relay-suggest-add">
        <input
          className="relay-field relay-field-mono"
          value={host}
          placeholder={props.activeHost === '' ? 'example.com' : props.activeHost}
          aria-label="站点"
          spellCheck={false}
          onChange={(event) => setHost(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              add(host || props.activeHost);
            }
          }}
        />
        <button type="button" className="relay-button" disabled={(host || props.activeHost) === ''} onClick={() => add(host || props.activeHost)}>
          <Plus size={13} /> 添加站点
        </button>
      </div>
    </Section>
  );
}

/** 设置面板属性 */
export interface SettingsSheetProps {
  settings: Stored<PanelSettings>;
  suggestions: Stored<PanelSuggestions>;
  shortcuts: readonly Shortcut[];
  connected: boolean;
  workspace: string;
  modelCount: number;
  activeHost: string;
  onReload(): void;
  onRefreshModels(): void;
  onEditShortcut(shortcut: Shortcut | null): void;
  onRunShortcut(shortcut: Shortcut): void;
  onClose(): void;
}

/** 全高设置面板 */
export function SettingsSheet(props: SettingsSheetProps): ReactNode {
  const settings = props.settings.value;
  /** 合并设置补丁 */
  const update = (patch: Partial<PanelSettings>): void => props.settings.set({ ...settings, ...patch });
  /** 合并浮层补丁 */
  const overlay = (patch: Partial<PanelSettings['overlay']>): void => update({ overlay: { ...settings.overlay, ...patch } });
  return (
    <Sheet title="设置" full onClose={props.onClose}>
      <Connection
        connected={props.connected}
        workspace={props.workspace}
        modelCount={props.modelCount}
        onReload={props.onReload}
        onRefreshModels={props.onRefreshModels}
      />
      <Section title="会话">
        <div className="relay-set-row relay-set-row-stack">
          <span>新对话</span>
          <Segmented
            label="新对话"
            value={settings.newChat}
            options={[
              { value: 'attach', label: '附着当前会话' },
              { value: 'panel', label: '新建面板会话' },
            ]}
            onChange={(newChat) => update({ newChat })}
          />
        </div>
        <label className="relay-form-row">
          <span className="relay-form-label">默认工作目录</span>
          <input
            className="relay-field relay-field-mono"
            defaultValue={settings.defaultCwd}
            key={settings.defaultCwd}
            spellCheck={false}
            onBlur={(event) => update({ defaultCwd: event.target.value.trim() || '~' })}
          />
        </label>
      </Section>
      <Section title="外观">
        <div className="relay-set-row relay-set-row-stack">
          <span>主题</span>
          <Segmented
            label="主题"
            value={settings.theme}
            options={[
              { value: 'system', label: '跟随系统' },
              { value: 'light', label: '亮色' },
              { value: 'dark', label: '暗色' },
            ]}
            onChange={(theme) => update({ theme })}
          />
        </div>
        <ToggleRow
          label="页面浮层"
          hint="页面上的工作标签与停止按钮"
          checked={settings.overlay.enabled}
          onChange={(enabled) => overlay({ enabled })}
        />
      </Section>
      <Suggestions suggestions={props.suggestions} activeHost={props.activeHost} />
      <Section title="快捷指令">
        {props.shortcuts.length === 0 ? (
          <p className="relay-set-note">把提示词保存为快捷指令，即可用 /name 或定时运行。</p>
        ) : null}
        {sortShortcuts(props.shortcuts).map((shortcut) => (
          <div key={shortcut.id} className="relay-shortcut-row">
            <span className="relay-set-row-copy">
              <span className="relay-mono">/{shortcut.name}</span>
              <span className="relay-set-hint relay-clip">{shortcut.prompt.replace(/\s+/g, ' ')}</span>
              {shortcut.schedule !== undefined ? (
                <span className="relay-set-hint">
                  {scheduleCaption(shortcut.schedule)}
                  {shortcut.lastRunError !== undefined ? <span className="relay-set-hint-error"> · 上次失败：{shortcut.lastRunError}</span> : null}
                </span>
              ) : null}
            </span>
            <button type="button" className="relay-icon-btn" aria-label={`立即运行 /${shortcut.name}`} title="立即运行" onClick={() => props.onRunShortcut(shortcut)}>
              <Play size={14} />
            </button>
            <button type="button" className="relay-icon-btn" aria-label={`编辑 /${shortcut.name}`} title="编辑" onClick={() => props.onEditShortcut(shortcut)}>
              <Pencil size={14} />
            </button>
          </div>
        ))}
        <div className="relay-set-actions">
          <button type="button" className="relay-button" onClick={() => props.onEditShortcut(null)}>
            <Plus size={13} /> 新建快捷指令
          </button>
        </div>
      </Section>
    </Sheet>
  );
}
