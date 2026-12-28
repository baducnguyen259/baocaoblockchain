import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import pg from "pg";

const hashToken = (token) => createHash("sha256").update(token).digest("hex");

// null cho toàn sổ, danh sách rỗng không khớp sinh viên nào. Lọc trước khi phân trang.
const studentScope = parameter => `(${parameter}::jsonb IS NULL OR
  jsonb_build_array(file->'transcript'->>'institution', file->'transcript'->>'studentId')
  IN (SELECT value FROM jsonb_array_elements(${parameter}::jsonb)))`;
const encodeScope = scope => scope === null ? null : JSON.stringify(scope ?? []);

export async function openOfficeStore(connectionString) {
  if (!connectionString) throw new Error("Cần cấu hình DATABASE_URL.");
  const db = new pg.Pool({ connectionString, connectionTimeoutMillis: 5000 });
  db.on("error", () => console.error("Kết nối PostgreSQL bị gián đoạn."));
  try {
    const schema = await readFile(new URL("../../database/schema.sql", import.meta.url), "utf8");
    await db.query(schema);
  } catch (error) {
    await db.end();
    throw error;
  }
  return {
    close: () => db.end(),
    async registrars(administrator) {
      const { rows } = await db.query(
        "SELECT username, wallet, faculty FROM office_staff WHERE wallet IS NULL OR lower(wallet) <> lower($1) ORDER BY username",
        [administrator]
      );
      return rows;
    },
    async createRegistrar(username, passwordHash, faculty) {
      const { rows } = await db.query(`
        INSERT INTO office_staff (username, password_hash, faculty) VALUES ($1, $2, $3)
        ON CONFLICT (username) DO NOTHING RETURNING username, wallet, faculty
      `, [username, passwordHash, faculty]);
      return rows[0];
    },
    async assignFaculty(username, faculty, administrator, previous) {
      const { rowCount } = await db.query(`
        UPDATE office_staff SET faculty = $2 WHERE username = $1 AND faculty IS NOT DISTINCT FROM $4
          AND lower(wallet) IS DISTINCT FROM lower($3)
      `, [username, faculty, administrator, previous]);
      return rowCount === 1;
    },
    async linkWallet(username, wallet) {
      const client = await db.connect();
      try {
        await client.query("BEGIN");
        // Serialize wallet checks with account creation, including the existing CLI.
        await client.query("LOCK TABLE office_staff IN SHARE ROW EXCLUSIVE MODE");
        const { rowCount } = await client.query(`
          UPDATE office_staff SET wallet = $2 WHERE username = $1 AND wallet IS NULL
          AND NOT EXISTS (SELECT 1 FROM office_staff WHERE lower(wallet) = lower($2))
        `, [username, wallet]);
        await client.query("COMMIT");
        return rowCount === 1;
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    },
    async provision(username, passwordHash, wallet) {
      const client = await db.connect();
      try {
        await client.query("BEGIN");
        await client.query(`
          INSERT INTO office_staff (username, password_hash, wallet) VALUES ($1, $2, $3)
          ON CONFLICT (username) DO UPDATE SET password_hash = $2, wallet = $3
        `, [username, passwordHash, wallet]);
        await client.query("DELETE FROM office_sessions WHERE username = $1", [username]);
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    },
    async credentials(username) {
      const { rows } = await db.query("SELECT * FROM office_staff WHERE username = $1", [username]);
      return rows[0];
    },
    async login(token, staff, expiresAt) {
      await db.query("DELETE FROM office_sessions WHERE expires_at <= now()");
      const { rowCount } = await db.query(`
        INSERT INTO office_sessions
        SELECT $1, username, $2 FROM office_staff
        WHERE username = $3 AND password_hash = $4 AND wallet IS NOT DISTINCT FROM $5
      `, [hashToken(token), expiresAt, staff.username, staff.password_hash, staff.wallet]);
      return rowCount === 1;
    },
    async session(token) {
      const { rows } = await db.query(`
        SELECT staff.username, staff.wallet, staff.faculty FROM office_sessions sessions
        JOIN office_staff staff USING (username)
        WHERE token_hash = $1 AND expires_at > now()
      `, [hashToken(token)]);
      return rows[0];
    },
    async logout(token) {
      await db.query("DELETE FROM office_sessions WHERE token_hash = $1", [hashToken(token)]);
    },
    async stage(registryId, staff, files) {
      await db.query(`
        INSERT INTO office_transcripts (registry_id, fingerprint, wallet, created_by, file)
        SELECT $1, item->>'fingerprint', $2, $3, item FROM jsonb_array_elements($4::jsonb) item
        ON CONFLICT DO NOTHING
      `, [registryId, staff.wallet, staff.username, JSON.stringify(files)]);
    },
    async confirm(registryId, wallet, fingerprints) {
      await db.query(`
        UPDATE office_transcripts SET confirmed_at = now()
        WHERE registry_id = $1 AND wallet = $2 AND fingerprint = ANY($3::text[]) AND confirmed_at IS NULL
      `, [registryId, wallet, fingerprints]);
    },
    async list(registryId, before, scope) {
      const { rows } = await db.query(`
        SELECT fingerprint, wallet, created_by AS "createdBy", file->'transcript'->>'studentId' AS "studentId",
          file->'transcript'->>'studentName' AS "studentName", file->'transcript'->>'term' AS term,
          created_at::text AS "createdAt", confirmed_at AS "confirmedAt"
        FROM (
          SELECT DISTINCT ON (fingerprint) * FROM office_transcripts WHERE registry_id = $1
            AND ${studentScope("$4")}
          ORDER BY fingerprint, confirmed_at NULLS LAST, created_at, wallet
        ) records
        WHERE $2::timestamptz IS NULL OR (created_at, fingerprint) < ($2::timestamptz, $3)
        ORDER BY created_at DESC, fingerprint DESC LIMIT 51
      `, [registryId, before?.createdAt ?? null, before?.fingerprint ?? null, encodeScope(scope)]);
      return rows;
    },
    async confirmed(registryId, scope) {
      const { rows } = await db.query(`
        SELECT file FROM office_transcripts WHERE registry_id=$1 AND confirmed_at IS NOT NULL
          AND ${studentScope("$2")} ORDER BY created_at
      `, [registryId, encodeScope(scope)]);
      return rows.map(row => row.file);
    },
    async document(registryId, fingerprint, scope) {
      const { rows } = await db.query(`
        SELECT file FROM office_transcripts WHERE registry_id = $1 AND fingerprint = $2
          AND ${studentScope("$3")}
        ORDER BY confirmed_at NULLS LAST, created_at, wallet LIMIT 1
      `, [registryId, fingerprint, encodeScope(scope)]);
      return rows[0]?.file;
    }
  };
}
