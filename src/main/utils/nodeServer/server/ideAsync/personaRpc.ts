/**
 * personaRpc — 多人设设置与生效查询的 action 处理器。
 *
 * 由 /ide/settings-actions/rpc 分发；工作区键按调用窗口解析。
 */
import type {
  PersonaConfig,
  PersonaFileName,
  PersonaLibraryId,
  PersonaSource,
  WorkspaceTarget,
} from '../../../aiRuntime/ide/persona/personaTypes';
import {
  convertCardToManual,
  exportCard,
  importCard,
  readCardPreview,
} from '../../../aiRuntime/ide/persona/personaCardService';
import {
  previewPersonaLorebookMatch,
  readPersonaLorebookSummary,
} from '../../../aiRuntime/ide/persona/personaLorebookService';
import {
  clearPersonaThreadOverride,
  copyPersonaToOriginal,
  createPersona,
  deletePersona,
  getPersonaState,
  listPersonas,
  readPersonaFiles,
  resolveEffectivePersonaState,
  setActivePersona,
  getPersonaApplyScopes,
  setPersonaApplyScopes,
  setPersonaEnabled,
  setPersonaTargets,
  setPersonaThreadOverride,
  setStCompatEnabled,
  updatePersona,
  writePersonaFile,
} from '../../../aiRuntime/ide/persona/personaService';
import { readIdeRootForWindow } from './workspaceWindowRoots';

/** 合法人设文件键 */
const PERSONA_FILES: ReadonlySet<PersonaFileName> = new Set(['IDENTITY', 'SOUL', 'AGENTS', 'USER']);

/** 合法开源库标识 */
const PERSONA_LIBRARIES: ReadonlySet<PersonaLibraryId> = new Set([
  'tavern',
  'agent-persona',
  'persona-manager',
]);

/** 人设 action 统一响应 */
export interface PersonaRpcResponse {
  /** 是否成功 */
  ok: boolean;
  /** 错误说明 */
  error?: string;
  /** 附加数据 */
  [key: string]: unknown;
}

/**
 * 读取字符串字段
 * @param value 原始值
 * @returns 字符串或空串
 */
function readString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/**
 * 读取布尔字段
 * @param value 原始值
 * @returns 布尔值
 */
function readBoolean(value: unknown): boolean {
  return value === true;
}

/**
 * 解析调用窗口的工作区键
 * @param yunaWinId 窗口标识
 * @returns 工作区键或 undefined
 */
function resolveWorkspaceKey(yunaWinId: string): string | undefined {
  return readIdeRootForWindow(yunaWinId) ?? undefined;
}

/**
 * 分发人设 action
 * @param action action 名
 * @param payload 请求载荷
 * @param yunaWinId 调用窗口标识
 * @returns 响应
 */
export async function handlePersonaAction(
  action: string,
  payload: Record<string, unknown>,
  yunaWinId: string,
): Promise<PersonaRpcResponse> {
  const workspaceKey = resolveWorkspaceKey(yunaWinId);
  try {
    switch (action) {
      case 'settings:agentPersonaList': {
        const state = await listPersonas(workspaceKey, readString(payload.threadId));
        return {
          ok: true,
          registry: state.registry,
          effectivePersonaId: state.effectivePersonaId,
          matchedBy: state.matchedBy,
        };
      }
      case 'settings:agentPersonaGet': {
        const state = await getPersonaState(readString(payload.id));
        return {
          ok: true,
          summary: state.summary,
          config: state.config,
          files: state.files,
        };
      }
      case 'settings:agentPersonaEffective': {
        const state = await resolveEffectivePersonaState(workspaceKey, readString(payload.threadId));
        return {
          ok: true,
          personaId: state.personaId,
          matchedBy: state.matchedBy,
          summary: state.summary,
          config: state.config,
        };
      }
      case 'settings:agentPersonaCreate': {
        const libraryId = readString(payload.libraryId);
        if (libraryId && !PERSONA_LIBRARIES.has(libraryId as PersonaLibraryId)) {
          return { ok: false, error: 'invalid-persona-library' };
        }
        const summary = await createPersona({
          name: readString(payload.name),
          source: (readString(payload.source) === 'card' ? 'card' : 'manual') as PersonaSource,
          ...(libraryId ? { libraryId: libraryId as PersonaLibraryId } : {}),
          ...(payload.config && typeof payload.config === 'object'
            ? { config: payload.config as PersonaConfig }
            : {}),
          ...(payload.enabled === true ? { enabled: true } : {}),
        });
        return { ok: true, persona: summary };
      }
      case 'settings:agentPersonaUpdate': {
        const existing = await getPersonaState(readString(payload.id));
        if (existing.summary.readOnly) {
          return { ok: false, error: 'persona-read-only' };
        }
        const summary = await updatePersona({
          id: readString(payload.id),
          ...(typeof payload.name === 'string' ? { name: payload.name } : {}),
          ...(payload.config && typeof payload.config === 'object'
            ? { config: payload.config as Partial<PersonaConfig> }
            : {}),
          ...(Array.isArray(payload.targets)
            ? { targets: payload.targets as WorkspaceTarget[] }
            : {}),
        });
        return { ok: true, persona: summary };
      }
      case 'settings:agentPersonaDelete': {
        const existing = await getPersonaState(readString(payload.id));
        if (existing.summary.readOnly) {
          return { ok: false, error: 'persona-read-only' };
        }
        const result = await deletePersona(readString(payload.id));
        return { ...result, ok: true };
      }
      case 'settings:agentPersonaSetEnabled': {
        const summary = await setPersonaEnabled(readString(payload.id), readBoolean(payload.enabled));
        return { ok: true, persona: summary };
      }
      case 'settings:agentPersonaSetActive': {
        const summary = await setActivePersona(readString(payload.id));
        return { ok: true, persona: summary };
      }
      case 'settings:agentPersonaSetTargets': {
        const targets = Array.isArray(payload.targets) ? (payload.targets as WorkspaceTarget[]) : [];
        const summary = await setPersonaTargets(readString(payload.id), targets);
        return { ok: true, persona: summary };
      }
      case 'settings:agentPersonaReadFiles': {
        const files = await readPersonaFiles(readString(payload.id));
        return { ok: true, files };
      }
      case 'settings:agentPersonaWriteFile': {
        const file = readString(payload.file);
        if (!PERSONA_FILES.has(file as PersonaFileName)) {
          return { ok: false, error: 'invalid-persona-file' };
        }
        const existing = await getPersonaState(readString(payload.id));
        if (existing.summary.readOnly) {
          return { ok: false, error: 'persona-read-only' };
        }
        await writePersonaFile(
          readString(payload.id),
          file as PersonaFileName,
          readString(payload.content),
        );
        return { ok: true };
      }
      case 'settings:agentPersonaGetApplyScopes': {
        const scopes = await getPersonaApplyScopes();
        return { ok: true, scopes };
      }
      case 'settings:agentPersonaSetApplyScopes': {
        await setPersonaApplyScopes({
          ide: readBoolean(payload.ide),
          harness: readBoolean(payload.harness),
          runtimes: readBoolean(payload.runtimes),
        });
        return { ok: true };
      }
      case 'settings:agentPersonaSetStCompat': {
        await setStCompatEnabled(readBoolean(payload.enabled));
        return { ok: true };
      }
      case 'settings:agentPersonaImportCard': {
        const bytesBase64 = readString(payload.bytesBase64);
        if (!bytesBase64) {
          return { ok: false, error: 'missing-card-bytes' };
        }
        const result = await importCard({
          fileName: readString(payload.fileName) || 'card.json',
          bytes: new Uint8Array(Buffer.from(bytesBase64, 'base64')),
          ...(readString(payload.id) ? { personaId: readString(payload.id) } : {}),
          ...(readString(payload.name) ? { name: readString(payload.name) } : {}),
        });
        return {
          ok: true,
          persona: result.persona,
          card: result.card,
          warnings: result.warnings,
        };
      }
      case 'settings:agentPersonaExportCard': {
        const format = readString(payload.format) === 'original' ? 'original' : 'json';
        const result = await exportCard({ id: readString(payload.id), format });
        return { ok: true, fileName: result.fileName, bytesBase64: result.bytesBase64 };
      }
      case 'settings:agentPersonaReadCard': {
        const preview = await readCardPreview(readString(payload.id));
        return { ok: true, preview };
      }
      case 'settings:agentPersonaConvertToManual': {
        const summary = await convertCardToManual(readString(payload.id));
        return { ok: true, persona: summary };
      }
      case 'settings:agentPersonaCopyToOriginal': {
        const persona = await copyPersonaToOriginal(readString(payload.id));
        return { ok: true, persona };
      }
      case 'settings:agentPersonaSetThreadOverride': {
        await setPersonaThreadOverride(
          readString(payload.threadId),
          readString(payload.id),
        );
        return { ok: true };
      }
      case 'settings:agentPersonaClearThreadOverride': {
        await clearPersonaThreadOverride(readString(payload.threadId));
        return { ok: true };
      }
      case 'settings:agentPersonaReadLorebook': {
        const summary = await readPersonaLorebookSummary(readString(payload.id));
        return { ok: true, summary };
      }
      case 'settings:agentPersonaPreviewLorebook': {
        const result = await previewPersonaLorebookMatch({
          id: readString(payload.id),
          text: readString(payload.text),
          ...(typeof payload.maxContextTokens === 'number'
            ? { maxContextTokens: payload.maxContextTokens }
            : {}),
        });
        return { ok: true, preview: result };
      }
      default:
        return { ok: false, error: `unknown-persona-action:${action}` };
    }
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}
