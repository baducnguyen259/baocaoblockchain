import { hashStudentId } from "#shared/transcript.js";
import { rememberTransaction } from "./reconciliation.js";
import { officeRequest } from "./office.js";

export function studentKey({ transcript }) {
  return JSON.stringify([transcript.studentId, transcript.institution]);
}

// Gửi mã gốc khi lưu bản đính chính để phân biệt với việc phát hành trùng.
export async function stageDocuments(chain, files, previous) {
  if (chain.isLive) await officeRequest("documents", previous ? { files, previous } : files);
}

// Ghi lại mã ngay khi giao dịch được gửi, không chờ RPC xác nhận khối.
function track(chain, account, files, onSent) {
  return hash => {
    if (chain.isLive && hash) void rememberTransaction(files, account, hash);
    onSent?.(hash);
  };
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

export async function issueDocument(chain, account, file, correctionDigest, onSent, onRevoke) {
  const existing = await chain.lookup(file.fingerprint);
  const twoStep = correctionDigest && chain.twoStepCorrection;
  if (twoStep) {
    const old = await chain.lookup(correctionDigest);
    if (!old || old.issuer !== account || old.revokedAt) throw new Error("Bản gốc không hợp lệ hoặc khác ví phát hành.");
  }
  const studentHash = chain.isLive ? null : hashStudentId(file.transcript.studentId, chain.config.registryId);
  const sent = track(chain, account, [file], onSent);
  if (!existing) {
    if (correctionDigest && !twoStep) await chain.replace(account, correctionDigest, file.fingerprint, studentHash, sent);
    else await chain.issue(account, file.fingerprint, sent, studentHash);
  } else if (existing.issuer !== account || existing.revokedAt ||
      (correctionDigest && (await chain.lookup(correctionDigest))?.replacement !== file.fingerprint)) {
    throw new Error("Mã xác thực đã được xử lý.");
  }
  const record = existing ?? await chain.lookup(file.fingerprint);
  if (twoStep && (record?.issuer !== account || record.revokedAt)) throw new Error("Chưa xác nhận được bản mới.");
  const saved = await saveConfirmed(chain, [file]);
  if (twoStep) {
    if (!saved) return { record, saved, pendingRevocation:true };
    onRevoke?.();
    try {
      await chain.revoke(account, correctionDigest);
    } catch {
      return { record, saved, pendingRevocation:true };
    }
  }
  return { record, saved };
}

export async function issueDocuments(chain, account, files, onSent) {
  const items = files.map((file) => ({
    fingerprint: file.fingerprint,
    studentIdHash: chain.isLive ? null : hashStudentId(file.transcript.studentId, chain.config.registryId)
  }));
  try {
    await chain.issueBatch(account, items, track(chain, account, files, onSent));
  } catch (error) {
    if (!chain.isLive || error.code === "ACTION_REJECTED" || !await saveConfirmed(chain, files)) throw error;
    return true;
  }
  return saveConfirmed(chain, files);
}
