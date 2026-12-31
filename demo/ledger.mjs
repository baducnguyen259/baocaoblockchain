import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { Contract, Transaction } from "ethers";
import { deployRegistry } from "../blockchain/scripts/deploy.mjs";

/** Phát lại các giao dịch đã lưu để khôi phục sổ demo hoặc triển khai sổ khi chạy lần đầu. */
export async function restoreLedger(client, office, registrar) {
  const root = resolve(process.env.DEMO_DATA_DIR || "database/demo");
  mkdirSync(root, { recursive: true });
  const lock = new DatabaseSync(resolve(root, "lock.sqlite"));
  lock.exec("BEGIN EXCLUSIVE");
  const db = new DatabaseSync(resolve(root, "ledger.sqlite"));
  db.exec(`CREATE TABLE IF NOT EXISTS blocks(height INTEGER PRIMARY KEY, stamp INTEGER, raw TEXT);
    CREATE TABLE IF NOT EXISTS settings(name TEXT PRIMARY KEY, value TEXT);
    CREATE TABLE IF NOT EXISTS files(id TEXT PRIMARY KEY, value TEXT);
    CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY, value TEXT);`);
  const saved = db.prepare("SELECT value FROM settings WHERE name='deployment'").get();
  let registry, deployment;
  let height = 0;
  // Lưu giao dịch và thời điểm của từng khối mới theo thứ tự chiều cao khối.
  async function checkpoint() {
    const last = await client.getBlockNumber();
    while (height < last) {
      const block = await client.getBlock(height + 1, true);
      const [tx] = block.prefetchedTransactions;
      if (block.length !== 1) throw Error("Khối demo cần đúng một giao dịch.");
      const raw = Transaction.from(tx).serialized;
      db.prepare("INSERT INTO blocks VALUES(?,?,?)").run(block.number, block.timestamp, raw);
      height++;
    }
  }
  if (saved) {
    deployment = JSON.parse(saved.value);
    for (const { stamp, raw } of db.prepare("SELECT * FROM blocks ORDER BY height").all()) {
      await client.send("evm_setNextBlockTimestamp", [stamp]);
      await client.send("eth_sendRawTransaction", [raw]);
      height++;
    }
    registry = new Contract(deployment.address, deployment.abi, office);
    if (await registry.registryId() !== deployment.registryId) throw Error("Sai sổ demo.");
  } else {
    await client.send("evm_setNextBlockTimestamp", [Math.floor(Date.now()/1000)]);
    ({ registry, deployment } = await deployRegistry(office));
    await (await registry.setIssuer(registrar.address, true)).wait();
    db.exec("BEGIN");
    await checkpoint();
    db.prepare("INSERT INTO settings VALUES('deployment',?)").run(JSON.stringify(deployment));
    db.exec("COMMIT");
  }
  await client.send("evm_setNextBlockTimestamp", [Math.max(Math.floor(Date.now()/1000), (await client.getBlock("latest")).timestamp + 1)]);
  // Nạp dữ liệu từ bảng SQLite vào Map và đồng bộ các lần ghi tiếp theo.
  function collection(table) {
    const map = new Map(db.prepare("SELECT * FROM " + table).all().map(row => [row.id, JSON.parse(row.value)]));
    // Ghi dữ liệu vào SQLite trước khi cập nhật bản sao trong bộ nhớ.
    map.set = (id, value) => {
      db.prepare("INSERT OR REPLACE INTO " + table + " VALUES(?,?)").run(id, JSON.stringify(value));
      return Map.prototype.set.call(map, id, value);
    };
    return map;
  }
  let writes = Promise.resolve();
  return { registry, deployment, lock, documents: collection("files"), users: collection("users"),
    // Xếp các lần lưu nối tiếp nhau để tránh ghi cùng một khối hai lần.
    save() { writes = writes.catch(() => {}).then(checkpoint); return writes; }
  };
}
