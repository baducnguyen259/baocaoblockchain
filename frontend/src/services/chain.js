import { hashStudentId } from "#shared/transcript.js";
import { BrowserProvider, Contract, getAddress, JsonRpcProvider, ZeroAddress, ZeroHash } from "ethers";
import { SEPOLIA_CHAIN_ID } from "#shared/sepolia.js";
import { appBaseUrl } from "../utils/format.js";
import { officeRequest } from "./office.js";

export async function openDemo() {
  const config = await loadConfig("demo.json");
  const rpcUrl = new URL("rpc", appBaseUrl()).href;
  const chain = await openRegistry(config, rpcUrl, async (provider, address) =>
    ({ signer: await provider.getSigner(address) }));
  function documentUrl(fingerprint) {
    return new URL(`demo-documents/${fingerprint}`, appBaseUrl());
  }
  return {
    ...chain,
    async saveDocuments(files) {
      const results = await Promise.allSettled(files.map(async (file) => {
        const response = await fetch(documentUrl(file.fingerprint), {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(file)
        });
        if (response.status !== 204) throw new Error("Không lưu được bảng điểm demo.");
      }));
      return results.every((result) => result.status === "fulfilled");
    },
    async readDocument(fingerprint) {
      const response = await fetch(documentUrl(fingerprint), { cache: "no-store" });
      if (!response.ok || !response.headers.get("content-type")?.includes("application/json")) return null;
      return response.json();
    }
  };
}

export async function openSepolia() {
  const rpcUrl = new URL("sepolia-rpc", appBaseUrl()).href;
  const config = await loadConfig("deployment.json");
  if (config.chainId !== SEPOLIA_CHAIN_ID) {
    throw new Error("Cấu hình sổ bảng điểm phải trỏ tới Sepolia.");
  }
  return openRegistry(config, rpcUrl, async (_provider, address) => {
    const wallet = getMetaMask();
    if (await readWalletAccount(wallet) !== address || !address) {
      throw new Error("Hãy kết nối đúng tài khoản MetaMask trên mạng Sepolia.");
    }
    const provider = new BrowserProvider(wallet, SEPOLIA_CHAIN_ID);
    try {
      return { signer: await provider.getSigner(address), close: () => provider.destroy() };
    } catch (error) {
      provider.destroy();
      throw error;
    }
  });
}

async function loadConfig(file) {
  const response = await fetch(new URL(file, appBaseUrl()), { cache: "no-store" });
  if (!response.ok || !response.headers.get("content-type")?.includes("application/json")) {
    throw new Error(file === "deployment.json"
      ? "Chưa có cấu hình triển khai Sepolia."
      : "Không tải được cấu hình blockchain cục bộ.");
  }
  return response.json();
}

export function getMetaMask() {
  const wallet = window.ethereum;
  return wallet?.providers?.find((provider) => provider.isMetaMask) ?? (wallet?.isMetaMask ? wallet : null);
}

export async function readWalletAccount(wallet) {
  if (!wallet) return "";
  const [chainId, accounts] = await Promise.all([
    wallet.request({ method: "eth_chainId" }),
    wallet.request({ method: "eth_accounts" })
  ]);
  return Number(chainId) === SEPOLIA_CHAIN_ID && accounts[0] ? getAddress(accounts[0]) : "";
}

export async function connectMetaMask(wallet, chooseAccount = false) {
  if (chooseAccount) {
    await wallet.request({ method: "wallet_requestPermissions", params: [{ eth_accounts: {} }] });
  } else {
    await wallet.request({ method: "eth_requestAccounts" });
  }
  const chainId = await wallet.request({ method: "eth_chainId" });
  if (Number(chainId) !== SEPOLIA_CHAIN_ID) {
    await wallet.request({
      method: "wallet_switchEthereumChain",
      params: [{ chainId: `0x${SEPOLIA_CHAIN_ID.toString(16)}` }]
    });
  }
  return readWalletAccount(wallet);
}

async function openRegistry(config, rpcUrl, getSigner) {
  const isLive = config.chainId === SEPOLIA_CHAIN_ID;
  const provider = new JsonRpcProvider(rpcUrl, undefined, { cacheTimeout: -1, polling: true });
  let registry;

  let administrator;
  try {
    registry = new Contract(config.address, config.abi, provider);
    const [network, registryId, owner] = await Promise.all([
      provider.getNetwork(), registry.registryId(), registry.administrator()
    ]);
    if (network.chainId !== BigInt(config.chainId) || registryId !== config.registryId) {
      throw new Error("Mạng blockchain và địa chỉ hợp đồng không khớp.");
    }
    administrator = owner;
  } catch (error) {
    provider.destroy();
    throw error;
  }

  async function send(address, submit, onSent) {
    const { signer, close } = await getSigner(provider, address);
    try {
      const transaction = await submit(registry.connect(signer));
      onSent?.();
      const receipt = isLive
        ? await provider.waitForTransaction(transaction.hash, 1, 180_000)
        : await transaction.wait();
      if (receipt?.status !== 1) throw new Error("Giao dịch không thành công.");
      return receipt;
    } finally {
      close?.();
    }
  }

  return buildChain(config, administrator, registry, provider, send);
}

export async function issuanceLogs(registry, filter, start, last) {
  const logs = [];
  for (let from = start; from <= last; from += 50000) {
    logs.push(...await registry.queryFilter(filter, from, Math.min(from + 49999, last)));
  }
  return logs;
}

function buildChain(config, administrator, registry, provider, send) {
  const isLive = config.chainId === SEPOLIA_CHAIN_ID;
  const nativeReplace = registry.interface.hasFunction("replace");
  const twoStepCorrection = isLive && !nativeReplace && registry.interface.hasFunction("revoke");
  const supportsIssuerNames = registry.interface.hasFunction("setIssuerName");
  function args(files, previous) {
    return [files.map(f => f.fingerprint), files.map(f => isLive ? ZeroHash : hashStudentId(f.transcript.studentId, config.registryId)), previous || ZeroHash];
  }
  async function readRecord(fingerprint, record, links) {
    let replacement = null;
    if (nativeReplace && record.revokedAt) replacement = await registry.replacements(fingerprint);
    if (twoStepCorrection && record.revokedAt) {
      links ??= await officeRequest(`campus/corrections?previous=${fingerprint}`).catch(() => ({}));
      replacement = links[fingerprint] ?? null;
    }
    return {
      issuer: record.issuer, issuedAt: Number(record.issuedAt), revokedAt: Number(record.revokedAt),
      replacement: replacement === ZeroHash ? null : replacement
    };
  }
  return {
    config,
    isLive,
    administrator,
    supportsCorrections: nativeReplace || twoStepCorrection,
    twoStepCorrection,
    supportsIssuerNames,
    supportsDual: registry.interface.hasFunction("dualControl"),
    dual: () => registry.interface.hasFunction("dualControl") && registry.dualControl(),
    policy: (account, enabled) => send(account, c => c.setDualControl(enabled)),
    propose: (account, files, previous) => send(account, c => c.propose(...args(files,previous))),
    async pending({ issuer, files, previous }) {
      return registry.pending(await registry.proposalKey(issuer,...args(files,previous)));
    },
    approve: (account, item) => send(account, c => c.approve(item.issuer,...args(item.files,item.previous))),
    async explorer(end) {
      const last = end ?? await provider.getBlockNumber();
      const start = Math.max(config.deploymentBlock,last-499);
      const logs = await registry.queryFilter("*",start,last);
      const groups = Map.groupBy(logs.reverse(),log => log.transactionHash);
      const rows = await Promise.all([...groups].map(async ([hash,events]) => {
        const receipt = await provider.getTransactionReceipt(hash);
        const block = await provider.getBlock(receipt.blockNumber);
        return { hash, block:receipt.blockNumber, from:receipt.from, time:block.timestamp,
          gas:receipt.gasUsed.toString(), fee:receipt.fee.toString(),
          events:events.map(e => e.fragment?.name || "Event") };
      }));
      return { rows, start, last };
    },
    close: () => provider.destroy(),
    canIssue: (address) => {
      if (!address || typeof address !== "string") return Promise.resolve(false);
      return registry.authorizedIssuers(address);
    },
    async lookup(fingerprint) {
      const record = await registry.records(fingerprint);
      if (record.issuer === ZeroAddress) return null;
      const [details, issuerName] = await Promise.all([
        readRecord(fingerprint, record),
        supportsIssuerNames ? registry.issuerNames(record.issuer) : ""
      ]);
      return { ...details, issuerName };
    },
    async history(studentIdHash = null) {
      const issuedFilter = registry.filters.TranscriptIssued(null, null, studentIdHash || null);
      const last = await provider.getBlockNumber();
      const issuedLogs = await issuanceLogs(registry, issuedFilter, config.deploymentBlock, last);
      const links = twoStepCorrection ? await officeRequest("campus/corrections") : {};
      return Promise.all([...issuedLogs].reverse().map(async (log) => {
        const [fingerprint, , studentIdHash] = log.args;
        const details = await readRecord(fingerprint, await registry.records(fingerprint), links);
        return {
          ...details, fingerprint, studentIdHash,
          pendingReplacement: !details.revokedAt && links[fingerprint],
          transactionHash: log.transactionHash
        };
      }));
    },
    subscribe(onUpdate) {
      const handler = () => onUpdate();
      const issued = registry.on("TranscriptIssued", handler).catch(() => {});
      const revoked = registry.on("TranscriptRevoked", handler).catch(() => {});
      return () => {
        void issued.then(() => registry.off("TranscriptIssued", handler)).catch(() => {});
        void revoked.then(() => registry.off("TranscriptRevoked", handler)).catch(() => {});
      };
    },
    issue(address, fingerprint, onSent, studentIdHash = null) {
      return send(address, (contract) => !isLive && studentIdHash
        ? contract.issueWithStudent(fingerprint, studentIdHash)
        : contract.issue(fingerprint), onSent);
    },
    issueBatch(address, items, onSent) {
      const fingerprints = items.map((item) => item.fingerprint);
      const studentHashes = items.map((item) => isLive ? ZeroHash : item.studentIdHash);
      return send(address, (contract) => contract.issueBatch(fingerprints, studentHashes), onSent);
    },
    revoke(address, fingerprint) {
      return send(address, (contract) => contract.revoke(fingerprint));
    },
    replace(address, previous, fingerprint, studentIdHash, onSent) {
      return send(address, (contract) => contract.replace(previous, fingerprint, studentIdHash ?? ZeroHash), onSent);
    },
    grantIssuer(address, issuer) {
      return send(address, (contract) => contract.setIssuer(issuer, true));
    },
    setIssuerName(address, issuer, name) {
      return send(address, (contract) => contract.setIssuerName(issuer, name));
    }
  };
}
