import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import pg from "pg";

const hashToken = (token) => createHash("sha256").update(token).digest("hex");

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
        "SELECT username, wallet FROM office_staff WHERE lower(wallet) <> lower($1) ORDER BY username",
        [administrator]
      );
      return rows;
    },
    async createRegistrar(username, passwordHash, wallet) {
      const client = await db.connect();
      try {
        await client.query("BEGIN");
        // Serialize wallet checks with account creation, including the existing CLI.
        await client.query("LOCK TABLE office_staff IN SHARE ROW EXCLUSIVE MODE");
        const { rowCount } = await client.query(`
          INSERT INTO office_staff (username, password_hash, wallet)
          SELECT $1, $2, $3 WHERE NOT EXISTS (SELECT 1 FROM office_staff WHERE lower(wallet) = lower($3))
          ON CONFLICT (username) DO NOTHING
        `, [username, passwordHash, wallet]);
        await client.query("COMMIT");
        return rowCount === 1 ? { username, wallet } : null;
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
          INSERT INTO office_staff VALUES ($1, $2, $3)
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
        WHERE username = $3 AND password_hash = $4 AND wallet = $5
      `, [hashToken(token), expiresAt, staff.username, staff.password_hash, staff.wallet]);
      return rowCount === 1;
    },
    async session(token) {
      const { rows } = await db.query(`
        SELECT staff.username, staff.wallet FROM office_sessions sessions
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
    async list(registryId, wallet, before) {
      const { rows } = await db.query(`
        SELECT fingerprint, file->'transcript'->>'studentId' AS "studentId",
          file->'transcript'->>'studentName' AS "studentName", file->'transcript'->>'term' AS term,
          created_at::text AS "createdAt", confirmed_at AS "confirmedAt"
        FROM office_transcripts WHERE registry_id = $1 AND wallet = $2
          AND ($3::timestamptz IS NULL OR (created_at, fingerprint) < ($3::timestamptz, $4))
        ORDER BY created_at DESC, fingerprint DESC LIMIT 51
      `, [registryId, wallet, before?.createdAt ?? null, before?.fingerprint ?? null]);
      return rows;
    },
    async confirmed(registryId, wallet) {
      const { rows } = await db.query("SELECT file FROM office_transcripts WHERE registry_id=$1 AND wallet=$2 AND confirmed_at IS NOT NULL ORDER BY created_at", [registryId, wallet]);
      return rows.map(row => row.file);
    },
    async document(registryId, wallet, fingerprint) {
      const { rows } = await db.query(`
        SELECT file FROM office_transcripts WHERE registry_id = $1 AND wallet = $2 AND fingerprint = $3
      `, [registryId, wallet, fingerprint]);
      return rows[0]?.file;
    }
  };
}
