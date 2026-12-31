import { test } from "node:test";
import assert from "node:assert/strict";
import { rememberTransaction, restoreTransactions } from "../frontend/src/services/reconciliation.js";

test("Khôi phục đúng giao dịch của ví và sổ sau khi mất mạng, không lưu điểm hay gửi lại lệnh ký",async () => {
  const backup = Object.getOwnPropertyDescriptor(globalThis,"localStorage");
  const storage = Object.create({
    setItem(key,value) { this[key]=value; },
    getItem(key) { return this[key]; },
    removeItem(key) { delete this[key]; }
  });
  Object.defineProperty(globalThis,"localStorage",{ value:storage,configurable:true });
  try {
    const files=["a","b"].map(fingerprint=>({registryId:"registry",fingerprint,transcript:{studentId:"SV01"}}));
    await rememberTransaction(files,"wallet","tx",async()=>{throw Error("offline");});
    assert.equal(Object.keys(storage).length,1);
    assert.doesNotMatch(JSON.stringify(storage),/SV01/);
    const calls=[];
    // Ghi lại đường dẫn và dữ liệu máy chủ nhận được sau khi tải lại trang.
    const send=async (path,data)=>{calls.push([path,data]);};
    await restoreTransactions("other","wallet",send);
    await restoreTransactions("registry","other",send);
    assert.equal(calls.length,0);
    await restoreTransactions("registry","wallet",send);
    await restoreTransactions("registry","wallet",send);
    assert.deepEqual(calls,[["transactions",{txHash:"tx",fingerprints:["a","b"]}]]);
    assert.equal(Object.keys(storage).length,0);
  } finally {
    if (backup) Object.defineProperty(globalThis,"localStorage",backup);
    else delete globalThis.localStorage;
  }
});
