import { hashStudentId } from "#shared/transcript.js";
import { officeRequest } from "./office.js";

export function studentKey({ transcript }) {
  return JSON.stringify([transcript.studentId, transcript.institution]);
}

export async function stageDocuments(chain, files) {
  if (chain.isLive) await officeRequest("documents", files);
}

async function saveConfirmed(chain, files) {
  if (!chain.isLive) return chain.saveDocuments?.(files);
  try {
    const { confirmed } = await officeRequest("confirm", { fingerprints: files.map(({ fingerprint }) => fingerprint) });
    return confirmed === files.length;
  } catch {
    return false;
  }
}

export async function issueDocument(chain, account, file, correctionDigest, onSent) {
  const existing = await chain.lookup(file.fingerprint);
  const studentHash = chain.isLive ? null : hashStudentId(file.transcript.studentId, chain.config.registryId);
  if (!existing) {
    if (correctionDigest) await chain.replace(account, correctionDigest, file.fingerprint, studentHash, onSent);
    else await chain.issue(account, file.fingerprint, onSent, studentHash);
  } else if (existing.issuer !== account || existing.revokedAt ||
      (correctionDigest && (await chain.lookup(correctionDigest))?.replacement !== file.fingerprint)) {
    throw new Error("Mã xác thực đã được xử lý.");
  }
  const record = existing ?? await chain.lookup(file.fingerprint);
  const saved = await saveConfirmed(chain, [file]);
  return { record, saved };
}

export async function issueDocuments(chain, account, files, onSent) {
  const items = files.map((file) => ({
    fingerprint: file.fingerprint,
    studentIdHash: chain.isLive ? null : hashStudentId(file.transcript.studentId, chain.config.registryId)
  }));
  try {
    await chain.issueBatch(account, items, onSent);
  } catch (error) {
    if (!chain.isLive || error.code === "ACTION_REJECTED" || !await saveConfirmed(chain, files)) throw error;
  }
  return saveConfirmed(chain, files);
}
