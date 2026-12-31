import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, unlinkSync, rmdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import pg from "pg";
import { postgresCampus, importCampus } from "../backend/repositories/campus.mjs";

// Dùng một kết nối riêng để các bảng tạm tự hủy khi đóng nhóm kết nối.
test("Chuyển dữ liệu học vụ một lần, giữ nguyên SQLite và tách dữ liệu từng sổ", {
  skip: !process.env.TEST_DATABASE_URL
}, async () => {
  const pool = new pg.Pool({ connectionString:process.env.TEST_DATABASE_URL, max:1 });
  const dir = mkdtempSync(join(tmpdir(), "campus-test-"));
  const path = join(dir, "campus.sqlite");
  const src = new DatabaseSync(path);
  try {
    const schema = readFileSync(new URL("../database/schema.sql", import.meta.url),"utf8");
    await pool.query("SET search_path TO pg_temp");
    await pool.query(schema.replaceAll("CREATE TABLE", "CREATE TEMP TABLE"));
    src.exec(`CREATE TABLE profiles(id,issuer,data,username,password_hash);
      CREATE TABLE edits(fp,previous,reason,operator);
      CREATE TABLE pdf(digest,fingerprint);
      INSERT INTO edits VALUES('new','old','Sửa điểm','gv');
      INSERT INTO pdf VALUES('digest','fp');`);
    const student = { institution:"Trường Đại học Điện lực", studentId:"TEST001", faculty:"CNTT" };
    src.prepare("INSERT INTO profiles VALUES(?,?,?,?,?)").run("id","issuer",JSON.stringify(student),"sv","hash");
    await importCampus(pool,"A",path);
    const db = postgresCampus(pool,"A");
    assert.deepEqual(JSON.parse((await db.find(student.institution, student.studentId)).data),student);
    assert.equal((await db.student("id")).password_hash,"hash");
    assert.equal((await db.credentials("sv")).wallet,"id");
    assert.equal((await db.edits())[0].reason,"Sửa điểm");
    assert.equal((await db.pdf("digest")).fingerprint,"fp");
    await db.save("id","issuer",JSON.stringify(student),"sv","updated");
    await db.addEdit("new2","new","Lần 2","gv");
    await db.addPdf("digest2","fp2");
    await importCampus(pool,"A",path);
    assert.equal((await db.profiles()).length,1);
    assert.equal((await db.credentials("sv")).password_hash,"updated");
    assert.equal((await db.edits()).length,2);
    assert.equal((await db.pdf("digest2")).fingerprint,"fp2");
    assert.equal(src.prepare("SELECT password_hash FROM profiles").get().password_hash,"hash");
    const other = postgresCampus(pool,"B");
    assert.equal((await other.profiles()).length,0);
    assert.equal(await other.pdf("digest"),undefined);
    assert.deepEqual(await other.edits(),[]);
    src.exec("INSERT INTO profiles SELECT * FROM profiles");
    await assert.rejects(importCampus(pool,"B",path), { code:"23505" });
    assert.equal((await other.profiles()).length,0);
    src.exec("DELETE FROM profiles WHERE rowid=2");
    await importCampus(pool,"B",path);
    assert.equal((await other.profiles()).length,1);
  } finally {
    await pool.end();
    src.close();
    unlinkSync(path);
    rmdirSync(dir);
  }
});
