import { fail, readJson, send } from "../middlewares/http.mjs";

const hash = /^0x[0-9a-f]{64}$/u;

// Đối soát theo lô nhỏ, lưu kết quả từng lô trước khi đọc tiếp để có thể tiếp tục sau khi mất mạng.
export async function reconcile(req, res, { store, registry, registryId }, staff, path, scope) {
  const body = await readJson(req, 1024 * 1024);
  const all = path === "/confirm" && body?.all === true;
  const ids = body?.fingerprints;
  if (all ? ids !== undefined : !Array.isArray(ids) || !ids.length ||
      !ids.every(id => typeof id === "string" && hash.test(id)) || new Set(ids).size !== ids.length) {
    throw fail(400,"Danh sách mã xác thực không hợp lệ.");
  }
  const wallet = staff.wallet;
  const rows = await store.targets(registryId, wallet, all ? null : ids, scope);
  if (!all && ids.length !== rows.length) throw fail(404,"Không tìm thấy hồ sơ của ví này trong phạm vi được phép.");

  if (path === "/corrections/revoke") {
    const [row] = rows;
    if (rows.length !== 1 || !row.previous || row.state === "cancelled" || row.confirmedAt) {
      throw fail(409,"Không có bản đính chính đang chờ.");
    }
    const edit = (await store.campus.edits()).find(item => item.fp === row.fingerprint && item.previous === row.previous);
    if (!edit?.reason) throw fail(409,"Thiếu lý do đính chính. Kiểm tra lại yêu cầu trước khi thu hồi.");
    const old = await registry.record(row.previous);
    if (old.issuer !== wallet) throw fail(403,"Chỉ ví phát hành bản gốc được đính chính.");
    const tx = body.revokeHash;
    if (tx != null && (typeof tx !== "string" || !hash.test(tx))) throw fail(400,"Mã thu hồi không hợp lệ.");
    // Máy chủ quyết định bước kế tiếp từ trạng thái hợp đồng, không tin cờ thành công từ trình duyệt.
    if (!old.revokedAt) {
      if (tx) {
        await store.transition(registryId,wallet,[{fp:row.fingerprint,prior:row.state,state:"revoking",
          revocation:tx,manual:true,action:"revoke"}]);
        return send(res,200,{step:"wait",previous:row.previous});
      }
      if (row.revokeHash && await registry.revocationPending(row.revokeHash,wallet,row.previous)) {
        return send(res,200,{step:"wait",previous:row.previous});
      }
      return send(res,200,{step:"revoke",previous:row.previous});
    }
    const issuer = await registry.issuer(row.fingerprint);
    if (issuer && issuer !== wallet) throw fail(409,"Mã mới thuộc ví khác.");
    if (issuer) return send(res,200,{step:"confirm",previous:row.previous});
    if (row.txHash && row.state !== "failed") return send(res,200,{step:"wait",previous:row.previous});
    const changed = await store.transition(registryId,wallet,[{fp:row.fingerprint,prior:row.state,state:"ready",
      checked:true,action:row.state === "failed" ? "retry" : "revoked"}]);
    if (!changed.length) throw fail(409,"Hồ sơ vừa thay đổi, hãy làm mới.");
    return send(res,200,{step:"issue",previous:row.previous});
  }

  if (path === "/transactions") {
    const tx = body.txHash;
    if (typeof tx !== "string" || !hash.test(tx)) throw fail(400,"Mã giao dịch không hợp lệ.");
    if (rows.some(r => r.txHash && r.txHash !== tx || r.state === "cancelled")) {
      throw fail(409,"Hồ sơ đã có giao dịch khác hoặc đã hủy.");
    }
    // Mã giao dịch chỉ dùng theo dõi. Xác nhận phát hành luôn dựa trên ví trong hợp đồng.
    await store.transition(registryId,wallet,rows.map(r => ({
      fp:r.fingerprint, prior:r.state, state:r.confirmedAt ? "confirmed" : "sent", tx, action:"sent"
    })));
    return send(res,200,null);
  }
  if (path === "/cancel") {
    const [row] = rows;
    if (rows.length !== 1 || row.confirmedAt || row.state === "cancelled" ||
        (row.txHash && row.state !== "failed")) throw fail(409,"Chỉ được hủy hồ sơ chưa gửi hoặc giao dịch đã thất bại.");
    if (row.previous && ((await registry.record(row.previous)).revokedAt ||
        (row.revokeHash && await registry.revocationPending(row.revokeHash,wallet,row.previous)))) {
      throw fail(409,"Bản gốc đã thu hồi hoặc đang chờ giao dịch. Hãy tiếp tục cấp bản mới.");
    }
    if (await registry.issuer(row.fingerprint)) throw fail(409,"Mã đã phát hành. Hãy đối soát.");
    const changed = await store.transition(registryId,wallet,[{
      fp:row.fingerprint, prior:row.state, state:"cancelled", checked:true, action:"cancel"
    }]);
    if (!changed.length) throw fail(409,"Trạng thái hồ sơ vừa thay đổi. Hãy làm mới.");
    return send(res,200,null);
  }

  let confirmed = 0, failed = 0, unavailable = 0;
  const receipts = new Map();
  for (let start = 0; start < rows.length; start += 40) {
    const group = rows.slice(start,start+40);
    const updates = await Promise.all(group.map(async row => {
      try {
        if (row.previous && !row.confirmedAt) {
          const old = await registry.record(row.previous);
          if (old.issuer !== wallet || !old.revokedAt) {
            if (row.state === "cancelled") return null;
            return { fp:row.fingerprint,prior:row.state,state:"revoking",checked:true,manual:!body.automatic,action:"check" };
          }
        }
        const issuer = await registry.issuer(row.fingerprint);
        if (row.confirmedAt) {
          if (issuer === wallet) confirmed++;
          return null;
        }
        let state = row.state;
        if (issuer === wallet) state = "confirmed";
        else if (!issuer && row.previous && !row.txHash && row.state === "revoking") state = "ready";
        else if (issuer) state = "mismatch";
        else if (row.txHash && state === "sent") {
          if (!receipts.has(row.txHash)) receipts.set(row.txHash,registry.failedTransaction(row.txHash,wallet));
          if ((await receipts.get(row.txHash)).includes(row.fingerprint)) state = "failed";
        }
        return { fp:row.fingerprint, prior:row.state, state, checked:true,
          manual:!body.automatic, action:body.automatic ? "auto" : "check" };
      } catch {
        unavailable++;
        return null;
      }
    }));
    const changes = updates.filter(Boolean);
    if (!changes.length) continue;
    const saved = await store.transition(registryId,wallet,changes);
    confirmed += saved.filter(r => r.state === "confirmed").length;
    failed += saved.filter(r => r.state === "failed").length;
  }
  return send(res,200,{ total:rows.length, confirmed, failed, unavailable,
    pending:rows.length-confirmed-failed-unavailable });
}
