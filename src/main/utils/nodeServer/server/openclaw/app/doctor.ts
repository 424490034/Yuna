import type { LogicFuncProps } from '../../../router';
import { runOpenClawDoctor, runOpenClawDoctorFix } from '../../../../openclaw/utils/openclaw-doctor';

/* Doctor 请求体类型 */
interface DoctorRequestBody {
  mode?: 'diagnose' | 'fix';
}

/* 运行 OpenClaw Doctor 诊断 */
async function runDoctor({ requestBody }: LogicFuncProps<DoctorRequestBody, unknown>) {
  const { mode } = requestBody.body || {};
  const isFix = mode === 'fix';

  if (isFix) {
    return await runOpenClawDoctorFix();
  }

  return await runOpenClawDoctor();
}

export default runDoctor;
