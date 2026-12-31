import assert from "node:assert/strict";
import { Readable } from "node:stream";
import { test } from "node:test";
import { createSepoliaRpc } from "../backend/routes/sepolia-rpc.mjs";

const address = "0x" + "ab".repeat(20);
const chain = { jsonrpc:"2.0", id:1, method:"eth_chainId", params:[] };
const call = { ...chain, id:2, method:"eth_call", params:[{ to:address, data:"0x12345678" }, "latest"] };

test("Sepolia forwards registry reads only and rejects a mixed batch before forwarding", async t => {
  const upstream = t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url, "https://rpc.example");
    assert.equal(options.headers.cookie, undefined);
    return Response.json(JSON.parse(options.body));
  });
  const handler = createSepoliaRpc("https://rpc.example", address);
  // Gửi nội dung RPC giả lập qua bộ chuyển tiếp và thu lại phản hồi để kiểm tra.
  async function request(body) {
    const req = Readable.from([Buffer.from(JSON.stringify(body))]);
    req.method = "POST";
    req.headers = { "content-type":"application/json", cookie:"private" };
    // Ghi lại mã HTTP và đọc nội dung JSON khi bộ chuyển tiếp kết thúc phản hồi.
    const res = { writeHead(code) { this.status = code; }, end(data) { this.data = JSON.parse(data); } };
    await handler(req,res);
    return res;
  }
  assert.deepEqual((await request([chain,call])).data, [chain,call]);
  assert.deepEqual((await request(chain)).data, chain);
  assert.equal((await request([chain,{...call,method:"eth_sendRawTransaction"}])).status, 403);
  assert.equal((await request({...call,params:[{to:"0x" + "cc".repeat(20)}]})).status, 403);
  assert.equal((await request({...call,method:"eth_getLogs",params:[{}]})).status, 403);
  assert.equal(upstream.mock.callCount(), 2);
});
