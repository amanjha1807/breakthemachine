import { CodeAudit } from '../models/CodeAudit.js';
import { teachCode } from '../codeaudit/teach.js';
import { auditProject } from '../codeaudit/project/project.js';

// Runs a queued audit: a lesson about pasted code, or a project scan, and for agent
// mode the AI security agent.
// Each agent step is saved as it happens, so the dashboard shows it live.
export async function processAudit(audit) {
  await CodeAudit.updateOne({ _id: audit._id }, { $set: { trace: [] } });
  if (audit.mode === 'teach') {
    const report = await teachCode(audit.code, { replyLang: audit.replyLang });
    await CodeAudit.updateOne({ _id: audit._id, status: 'processing' }, { $set: { status: 'completed', error: null, ...report } });
    return;
  }
  const files = audit.files?.length ? audit.files : [{ path: 'snippet', language: audit.language, code: audit.code }];
  const report = await auditProject(files, {
    mode: audit.mode,
    replyLang: audit.replyLang,
    onStep: step => CodeAudit.updateOne({ _id: audit._id, status: 'processing' }, { $push: { trace: { ...step, at: new Date().toISOString() } } }),
  });
  await CodeAudit.updateOne({ _id: audit._id, status: 'processing' }, { $set: { status: 'completed', error: null, auditorVersion: 'code-audit-v2', ...report } });
}
