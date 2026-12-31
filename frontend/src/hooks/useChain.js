import { useEffect, useState } from "react";
import { connectMetaMask, getMetaMask, openDemo, openSepolia, readWalletAccount } from "../services/chain.js";

export function useChain(isLive, staff) {
  const [chain, setChain] = useState(null);
  const [connectionError, setConnectionError] = useState("");
  const [walletAccount, setWalletAccount] = useState("");
  const [permission, setPermission] = useState(null);
  const account = isLive ? walletAccount : staff?.wallet ?? "";
  const [wallet, setWallet] = useState(() => isLive ? getMetaMask() : null);
  const [walletError, setWalletError] = useState("");
  const [connectingLive, setConnectingLive] = useState(false);

  useEffect(() => {
    let current = true;
    let connection;
    const openChain = isLive ? openSepolia : openDemo;
    let retry;
    // Mở lại kết nối khi lần khởi tạo đầu tiên gặp lỗi mạng.
    function connect() {
      openChain().then((registry) => {
        if (!current) { registry.close(); return; }
        connection = registry;
        setChain(registry);
        setConnectionError("");
      }).catch((error) => {
        if (!current) return;
        setConnectionError(isLive
          ? `Không kết nối được sổ Sepolia. ${error.shortMessage ?? error.message}`
          : "Không kết nối được mạng demo. Hãy khởi động lại bằng npm run dev:demo.");
        if (isLive) retry = setTimeout(connect, 30000);
      });
    }
    connect();
    return () => {
      current = false;
      clearTimeout(retry);
      connection?.close();
    };
  }, []);

  useEffect(() => {
    if (!isLive || wallet) return;
    const detect = () => setWallet(getMetaMask());
    window.addEventListener("ethereum#initialized", detect);
    return () => window.removeEventListener("ethereum#initialized", detect);
  }, [wallet]);

  useEffect(() => {
    if (!wallet) return;
    let revision = 0;
    async function refresh() {
      const current = ++revision;
      setWalletError("");
      setWalletAccount("");
      setPermission(null);
      const address = await readWalletAccount(wallet).catch(() => "");
      if (current === revision) setWalletAccount(address);
    }
    function disconnect() {
      ++revision;
      setWalletAccount("");
      setPermission(null);
    }
    const events = ["accountsChanged", "chainChanged", "connect"];
    for (const event of events) wallet.on(event, refresh);
    wallet.on("disconnect", disconnect);
    refresh();
    return () => {
      ++revision;
      for (const event of events) wallet.removeListener(event, refresh);
      wallet.removeListener("disconnect", disconnect);
    };
  }, [wallet]);

  async function handleConnectMetaMask(chooseAccount = false) {
    const provider = wallet ?? getMetaMask();
    if (!provider) {
      setWalletError("Hãy mở trang trong trình duyệt đã cài MetaMask để kết nối ví.");
      return;
    }
    setWallet(provider);
    setConnectingLive(true);
    setWalletError("");
    try {
      const address = await connectMetaMask(provider, chooseAccount);
      if (!address) throw new Error("Hãy chọn một tài khoản MetaMask trên Sepolia.");
      setWalletAccount(address);
    } catch (error) {
      if (chooseAccount && error.code === 4001) return;
      setWalletError(chooseAccount && [-32601, 4200].includes(error.code)
        ? "Hãy mở MetaMask và chọn đúng tài khoản trong tiện ích."
        : error.code === 4902
        ? "Hãy bật mạng thử nghiệm Sepolia trong MetaMask rồi kết nối lại."
        : error.message || "Không kết nối được MetaMask.");
    } finally {
      setConnectingLive(false);
    }
  }

  useEffect(() => {
    if (!chain || !account) return;
    let current = true;
    let retry;
    // Chỉ thử lại khi RPC lỗi, không tự cấp quyền cho ví chưa được phép.
    function refreshPermission() {
      chain.canIssue(account).then((allowed) => {
        if (current) setPermission({ account, allowed });
      }).catch(() => {
        if (!current) return;
        setPermission({ account, allowed: false, failed: true });
        retry = setTimeout(refreshPermission, 30000);
      });
    }
    refreshPermission();
    return () => { current = false; clearTimeout(retry); };
  }, [chain, account, staff?.pending]);

  const walletMismatch = Boolean(isLive && staff?.wallet && account && account !== staff.wallet);
  const selectedPermission = permission?.account === account && !walletMismatch ? permission : null;

  return { chain, connectionError, account, selectedPermission, walletMismatch, connectingLive, walletError, handleConnectMetaMask };
}
