import { academicTermKey } from "#shared/academicTerms.js";
import { fail } from "../middlewares/http.mjs";

// Khóa theo trường, mã sinh viên và kỳ học, không phụ thuộc nonce sinh lại khi tải CSV.
const termKey = t => JSON.stringify([t.institution, t.studentId, academicTermKey(t.term)]);

// Lưu trạng thái từng mã theo đúng sổ và ví, kể cả khi người dùng đổi thiết bị.
export function reconciliationStore(db) {
  return {
    // Tuần tự hóa các lô cùng học kỳ để hai tab không cùng tạo bản chờ.
    async stage(registryId, staff, files, registry, previous) {
      const keys = new Set(files.map(f => termKey(f.transcript)));
      if (keys.size !== files.length) throw fail(400, "Lô có học kỳ trùng của cùng sinh viên.");
      const client = await db.connect();
      try {
        await client.query("BEGIN");
        await client.query(`SELECT pg_advisory_xact_lock(hashtextextended($1 || k, 0))
          FROM (SELECT unnest($2::text[]) AS k ORDER BY k) locks`, [registryId, [...keys]]);
        const { rows } = await client.query(`
          SELECT fingerprint, wallet, file->'transcript' AS transcript, confirmed_at, state
          FROM office_transcripts WHERE registry_id=$1
          AND file->'transcript'->>'studentId' = ANY($2::text[])`,
          [registryId, files.map(f => f.transcript.studentId)]);
        for (const row of rows) {
          if (!keys.has(termKey(row.transcript))) continue;
          const record = await registry.record(row.fingerprint);
          // Giao dịch có thể được đưa vào khối muộn sau khi trình duyệt mất mã giao dịch.
          if (record.revokedAt || (row.state === "cancelled" && BigInt(record.issuer) === 0n)) continue;
          if (previous === row.fingerprint && row.wallet === staff.wallet && record.issuer === staff.wallet) continue;
          throw fail(409, row.confirmed_at || BigInt(record.issuer) !== 0n
            ? "Học kỳ đã được phát hành. Vào Hồ sơ để đối soát hoặc Nhật ký để đính chính."
            : "Học kỳ đang chờ xử lý. Vào Hồ sơ để đối soát trước khi thử lại.");
        }
        const result = await client.query(`
          INSERT INTO office_transcripts (registry_id, fingerprint, wallet, created_by, file, audit)
          SELECT $1, item->>'fingerprint', $2, $3, item,
            jsonb_build_array(jsonb_build_object('state','waiting','at',now()))
          FROM jsonb_array_elements($4::jsonb) item
          ON CONFLICT (registry_id,fingerprint,wallet) DO UPDATE SET state='waiting', tx_hash=NULL,
            checked_at=NULL, created_at=now(), audit=office_transcripts.audit || excluded.audit
          WHERE office_transcripts.state='cancelled' AND office_transcripts.confirmed_at IS NULL`,
          [registryId, staff.wallet, staff.username, JSON.stringify(files)]);
        if (result.rowCount !== files.length) throw fail(409,"Mã đã được lưu. Hãy kiểm tra Hồ sơ.");
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    },

    // Lọc ở máy chủ để đối soát được tất cả trang mà không trả dữ liệu sinh viên cho trình duyệt.
    async targets(registryId, wallet, fingerprints, scope) {
      const { rows } = await db.query(`
        SELECT fingerprint, state, tx_hash AS "txHash", confirmed_at AS "confirmedAt"
        FROM office_transcripts WHERE registry_id=$1 AND wallet=$2
        AND (($3::text[] IS NULL AND confirmed_at IS NULL AND state NOT IN ('cancelled','failed'))
          OR fingerprint=ANY($3::text[]))
        AND ($4::jsonb IS NULL OR jsonb_build_array(file->'transcript'->>'institution',
          file->'transcript'->>'studentId') IN (SELECT value FROM jsonb_array_elements($4::jsonb)))
        ORDER BY created_at`, [registryId,wallet,fingerprints,scope === null ? null : JSON.stringify(scope)]);
      return rows;
    },

    // Chỉ cập nhật trạng thái chưa xác nhận. Kết quả cũ không được ghi đè giao dịch vừa nhận.
    async transition(registryId, wallet, entries) {
      const { rows } = await db.query(`
        UPDATE office_transcripts t SET state=e.state, tx_hash=coalesce(e.tx,t.tx_hash),
          confirmed_at=CASE WHEN e.state='confirmed' THEN coalesce(t.confirmed_at,now()) ELSE NULL END,
          checked_at=CASE WHEN e.checked THEN now() ELSE t.checked_at END,
          audit=CASE WHEN e.state<>t.state OR e.tx IS DISTINCT FROM t.tx_hash AND e.tx IS NOT NULL
            OR e.manual THEN t.audit || jsonb_build_array(jsonb_build_object(
              'at',now(),'state',e.state,'hash',coalesce(e.tx,t.tx_hash),'action',e.action))
            ELSE t.audit END
        FROM jsonb_to_recordset($3::jsonb) AS e(fp text, state text, prior text, tx text, checked boolean, manual boolean, action text)
        WHERE t.registry_id=$1 AND t.wallet=$2 AND t.fingerprint=e.fp AND (t.confirmed_at IS NULL OR (e.state='confirmed' AND e.tx IS NOT NULL AND t.tx_hash IS NULL))
          AND (t.state=e.prior OR e.state='confirmed')
          AND (e.tx IS NULL OR t.tx_hash IS NULL OR t.tx_hash=e.tx)
        RETURNING t.fingerprint, t.state`, [registryId,wallet,JSON.stringify(entries)]);
      return rows;
    }
  };
}
