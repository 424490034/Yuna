// src/main/utils/nodeServer/server/ai/binaryPreference.ts
// info 二进制偏好存储后端 handler（query/edit/reset，默认 POST）
import { BinaryPreferenceStore } from '../../store/ai/binaryPreference';
import type { BinaryPreferenceData } from '../../store/ai/binaryPreference';
import { BinaryManager } from '../../../binary/BinaryManager';
import type { BinaryApplication, CustomToolDefinition } from '../../../../../shared/types/binary';

// info 查询偏好数据（含幂等迁移触发）
export async function queryBinaryPreferenceHandler(): Promise<{ data: BinaryPreferenceData }> {
  await BinaryPreferenceStore.migrateFromCodeCliStoreIfNeeded();
  return { data: await BinaryPreferenceStore.query() };
}

// info patch 编辑偏好数据
export async function editBinaryPreferenceHandler({
  requestBody,
}: {
  requestBody: { body: Partial<BinaryPreferenceData> };
}): Promise<{ data: { ok: boolean } }> {
  await BinaryPreferenceStore.edit(requestBody.body ?? {});
  return { data: { ok: true } };
}

// info 重置偏好数据
export async function resetBinaryPreferenceHandler(): Promise<{ data: { ok: boolean } }> {
  await BinaryPreferenceStore.reset();
  return { data: { ok: true } };
}

// info 全量工具应用事实快照（渲染层轮询，薄委托 BinaryManager）
export async function getBinaryToolSnapshotsHandler(): Promise<{
  data: Record<string, { fact: BinaryApplication; version?: string; latestVersion?: string }>;
}> {
  return { data: await BinaryManager.getToolSnapshots() };
}

// info 添加自定义工具（薄委托 BinaryManager，内建 preset 冲突 → 语法 → 重名校验；业务错误以 message 返回）
export async function addBinaryCustomToolHandler({
  requestBody,
}: {
  requestBody: { body: CustomToolDefinition };
}): Promise<{ data: { ok: boolean; message?: string } }> {
  try {
    await BinaryManager.addCustomTool(requestBody.body);
    return { data: { ok: true } };
  } catch (error) {
    return { data: { ok: false, message: error instanceof Error ? error.message : String(error) } };
  }
}

// info 删除自定义工具（按名称，薄委托 BinaryManager）
export async function removeBinaryCustomToolHandler({
  requestBody,
}: {
  requestBody: { body: { name: string } };
}): Promise<{ data: { ok: boolean } }> {
  await BinaryManager.removeCustomTool(requestBody.body.name);
  return { data: { ok: true } };
}

// info 查询工具运行时依赖者（薄委托 BinaryManager；未知 name 返回空数组）
export async function getBinaryToolDependentsHandler({
  requestBody,
}: {
  requestBody: { body: { name: string } };
}): Promise<{ data: { dependents: string[] } }> {
  const dependents = await BinaryManager.getDependents(requestBody.body.name);
  return { data: { dependents } };
}
