// Giữ liên kết qua các lần Render khởi động lại, tách dữ liệu theo sổ Sepolia.
export function postgresShares(db, registryId) {
  return {
    // Lưu bản mã và thông tin hết hạn, không ghi đè mã đã tồn tại.
    async create(key, data) {
      await db.query("INSERT INTO transcript_shares(registry_id,code_hash,data) VALUES($1,$2,$3)", [registryId,key,data]);
    },
    // Đọc thông tin để kiểm tra quyền quản lý hoặc giải mã bảng điểm.
    async get(key) {
      const result = await db.query("SELECT data FROM transcript_shares WHERE registry_id=$1 AND code_hash=$2", [registryId,key]);
      return result.rows[0]?.data;
    },
    // Chỉ tăng lượt đọc nếu liên kết chưa hết hạn và chưa bị thu hồi trong lúc giải mã.
    async viewed(key) {
      const result = await db.query(`UPDATE transcript_shares SET data=jsonb_set(data,'{views}',to_jsonb((data->>'views')::bigint + 1))
        WHERE registry_id=$1 AND code_hash=$2 AND data ? 'payload' AND (data->>'expiresAt')::bigint > $3`,
        [registryId,key,Date.now()]);
      return result.rowCount === 1;
    },
    // Xóa bản mã và giữ bộ đếm cùng trạng thái thu hồi cho người tạo.
    async revoke(key) {
      const result = await db.query(`UPDATE transcript_shares SET data=(data - 'payload') || '{"revoked":true}'::jsonb
        WHERE registry_id=$1 AND code_hash=$2 RETURNING data`,[registryId,key]);
      return result.rows[0].data;
    }
  };
}
