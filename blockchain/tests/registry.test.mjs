import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { BrowserProvider, hexlify, randomBytes, ZeroAddress, ZeroHash } from "ethers";
import { network } from "../scripts/network.mjs";
import { deployRegistry } from "../scripts/deploy.mjs";

let connection;
let provider;
let registry;
let registrar;
let guest;
let newIssuer;
const newDigest = () => hexlify(randomBytes(32));
const isRevert = (name) => (error) => error.revert?.name === name;

before(async () => {
  connection = await network.connect({ network: "node" });
  provider = new BrowserProvider(connection.provider, undefined, { cacheTimeout: -1 });
  const office = await provider.getSigner(0);
  registrar = await provider.getSigner(1);
  guest = await provider.getSigner(2);
  newIssuer = await provider.getSigner(3);
  ({ registry } = await deployRegistry(office));
  await (await registry.setIssuer(registrar.address, true)).wait();
});

after(async () => {
  provider?.destroy();
  await connection?.close();
});

test("a registrar issues a record and verification reads the recorded issuer and time", async () => {
  const digest = newDigest();
  assert.equal((await registry.records(digest)).issuer, ZeroAddress);
  const receipt = await (await registry.connect(registrar).issue(digest)).wait();
  const record = await registry.records(digest);
  assert.equal(record.issuer, registrar.address);
  assert.ok(record.issuedAt > 0);
  assert.equal(record.revokedAt, 0n);
  assert.ok(receipt.logs.some((log) => log.fragment?.name === "TranscriptIssued"));
  await assert.rejects(registry.issue.staticCall(digest), isRevert("AlreadyIssued"));
  await assert.rejects(registry.issue.staticCall(ZeroHash), isRevert("InvalidValue"));
});

test("a guest cannot issue or grant issuance rights", async () => {
  await assert.rejects(registry.connect(guest).issue.staticCall(newDigest()), isRevert("Unauthorized"));
  await assert.rejects(registry.connect(guest).setIssuer.staticCall(guest.address, true), isRevert("Unauthorized"));
  assert.equal(await registry.authorizedIssuers(guest.address), false);
});

test("only the original authorized issuer can replace a record, and failure preserves it", async () => {
  const issuer = registry.connect(registrar);
  const original = newDigest();
  const replacement = newDigest();
  await (await issuer.issue(original)).wait();
  await assert.rejects(registry.replace.staticCall(original, replacement, ZeroHash), isRevert("Unauthorized"));
  await assert.rejects(issuer.replace.staticCall(original, original, ZeroHash), isRevert("AlreadyIssued"));
  assert.equal((await registry.records(original)).revokedAt, 0n);
  await (await issuer.replace(original, replacement, ZeroHash)).wait();
  assert.equal(await registry.replacements(original), replacement);
  assert.ok((await registry.records(original)).revokedAt > 0n);
  assert.equal((await registry.records(replacement)).issuer, registrar.address);
  assert.equal((await registry.records(replacement)).revokedAt, 0n);
  await assert.rejects(issuer.replace.staticCall(original, newDigest(), ZeroHash), isRevert("AlreadyRevoked"));
});

test("only the administrator can confirm names for authorized issuer wallets", async () => {
  const name = "Phòng đào tạo";
  await assert.rejects(registry.connect(registrar).setIssuerName.staticCall(registrar.address, name), isRevert("Unauthorized"));
  await assert.rejects(registry.setIssuerName.staticCall(guest.address, name), isRevert("InvalidValue"));
  await (await registry.setIssuerName(registrar.address, name)).wait();
  assert.equal(await registry.issuerNames(registrar.address), name);
});

test("an issuer can revoke their own record and revoked digests cannot be issued again", async () => {
  const issuerRegistry = registry.connect(registrar);
  const digest = newDigest();
  await (await issuerRegistry.issue(digest)).wait();
  const otherDigest = newDigest();
  await (await registry.issue(otherDigest)).wait();
  await assert.rejects(issuerRegistry.revoke.staticCall(otherDigest), isRevert("Unauthorized"));
  await assert.rejects(registry.connect(guest).revoke.staticCall(digest), isRevert("Unauthorized"));
  const receipt = await (await issuerRegistry.revoke(digest)).wait();
  const revoked = await registry.records(digest);
  assert.ok(revoked.revokedAt >= revoked.issuedAt);
  assert.ok(receipt.logs.some((log) => log.fragment?.name === "TranscriptRevoked"));
  await assert.rejects(registry.revoke.staticCall(digest), isRevert("AlreadyRevoked"));
  await assert.rejects(registry.issue.staticCall(digest), isRevert("AlreadyIssued"));
  await assert.rejects(registry.revoke.staticCall(newDigest()), isRevert("RecordNotFound"));
});

test("the administrator can withdraw issuer rights and revoke that issuer's existing record", async () => {
  await (await registry.setIssuer(newIssuer.address, true)).wait();
  const digest = newDigest();
  const issuerRegistry = registry.connect(newIssuer);
  await (await issuerRegistry.issue(digest)).wait();
  await (await registry.setIssuer(newIssuer.address, false)).wait();
  await assert.rejects(issuerRegistry.issue.staticCall(newDigest()), isRevert("Unauthorized"));
  await assert.rejects(issuerRegistry.revoke.staticCall(digest), isRevert("Unauthorized"));
  assert.equal((await registry.records(digest)).revokedAt, 0n);
  await (await registry.revoke(digest)).wait();
  assert.ok((await registry.records(digest)).revokedAt > 0n);
});

test("issueWithStudent and issueBatch record digests with studentIdHash", async () => {
  const issuerRegistry = registry.connect(registrar);
  const singleDigest = newDigest();
  const studentHash = newDigest();
  const singleReceipt = await (await issuerRegistry.issueWithStudent(singleDigest, studentHash)).wait();
  const issuedLog = singleReceipt.logs.find((log) => log.fragment?.name === "TranscriptIssued");
  assert.ok(issuedLog);
  assert.equal(issuedLog.args.studentIdHash, studentHash);

  const batchDigests = [newDigest(), newDigest()];
  const batchHashes = [newDigest(), newDigest()];
  const batchReceipt = await (await issuerRegistry.issueBatch(batchDigests, batchHashes)).wait();
  const batchLogs = batchReceipt.logs.filter((log) => log.fragment?.name === "TranscriptIssued");
  assert.equal(batchLogs.length, 2);
  assert.equal((await registry.records(batchDigests[0])).issuer, registrar.address);
  assert.equal((await registry.records(batchDigests[1])).issuer, registrar.address);

  await assert.rejects(
    issuerRegistry.issueBatch.staticCall([newDigest()], [newDigest(), newDigest()]),
    isRevert("InvalidValue")
  );
  await assert.rejects(
    registry.connect(guest).issueBatch.staticCall([newDigest()], [newDigest()]),
    isRevert("Unauthorized")
  );
});

test("dual control binds both wallets, every digest and the correction target", async () => {
  const issuer = registry.connect(registrar);
  await (await registry.setIssuer(registrar.address,true)).wait();
  await (await registry.setDualControl(true)).wait();
  const a = newDigest(), b = newDigest(), c = newDigest();
  const batch = [[a,b],[ZeroHash,ZeroHash],ZeroHash];
  await assert.rejects(issuer.issue.staticCall(a),isRevert("Unauthorized"));
  await assert.rejects(issuer.issueBatch.staticCall(batch[0],batch[1]),isRevert("Unauthorized"));
  await (await issuer.propose(...batch)).wait();
  await assert.rejects(issuer.approve.staticCall(registrar.address,...batch),isRevert("Unauthorized"));
  await assert.rejects(registry.approve.staticCall(registrar.address,[b,a],batch[1],ZeroHash),isRevert("Unauthorized"));
  await (await registry.approve(registrar.address,...batch)).wait();
  assert.equal((await registry.records(b)).issuer,registrar.address);
  await assert.rejects(registry.approve.staticCall(registrar.address,...batch),isRevert("Unauthorized"));
  await assert.rejects(issuer.replace.staticCall(a,c,ZeroHash),isRevert("Unauthorized"));
  await (await issuer.propose([c],[ZeroHash],a)).wait();
  await (await registry.approve(registrar.address,[c],[ZeroHash],a)).wait();
  assert.equal(await registry.replacements(a),c);
  await (await registry.setDualControl(false)).wait();
});
