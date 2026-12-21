import { useState } from "react";
import { createRoot } from "react-dom/client";
import { Wallet, RotateCw } from "lucide-react";
import { getMetaMask, connectMetaMask } from "../services/chain.js";
import { Feedback } from "../components/ui/Ui.jsx";

async function sendDeployment() {
  const wallet = getMetaMask();
  if (!wallet) throw new Error("Hãy mở trang này trong Chrome đã cài MetaMask.");
  const response = await fetch(location.pathname + "/transaction");
  if (!response.ok) throw new Error("Không tải được giao dịch. Hãy kiểm tra máy chủ triển khai.");
  const { data, chainId } = await response.json();
  const from = await connectMetaMask(wallet);
  if (!from || await wallet.request({ method: "eth_chainId" }) !== chainId) {
    throw new Error("Hãy chọn tài khoản ví trên Sepolia.");
  }
  const balance = await wallet.request({ method: "eth_getBalance", params: [from, "latest"] });
  if (BigInt(balance) === 0n) throw new Error("Ví " + from + " chưa có SepoliaETH để trả gas.");
  return wallet.request({ method: "eth_sendTransaction", params: [{ from, data, chainId }] });
}

function DeployWallet() {
  const [hash, setHash] = useState("");
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState(false);
  const done = status?.tone === "good";

  async function deploy() {
    setBusy(true);
    try {
      const transaction = hash || await sendDeployment();
      setHash(transaction);
      setStatus({ text: "Đang kiểm tra giao dịch " + transaction + "…" });
      const response = await fetch(location.pathname + "/confirm/" + transaction, { method: "POST" });
      const result = await response.text();
      if (!response.ok) throw new Error(result);
      setStatus({ tone: "good", text: "Đã triển khai hợp đồng " + result + ". Chạy npm run dev để mở ứng dụng." });
    } catch (error) {
      const text = error.code === 4902 ? "Hãy bật mạng thử nghiệm Sepolia trong MetaMask rồi thử lại."
        : error.code === 4001 ? "Bạn đã từ chối yêu cầu trong MetaMask." : error.message;
      setStatus({ tone: "bad", text });
    } finally {
      setBusy(false);
    }
  }

  return <main className="mx-auto grid min-h-svh max-w-[600px] content-center px-5 py-10">
    <section className="card grid gap-5 sm:p-9">
      <Wallet className="size-12 rounded-xl bg-tint p-3 text-primary"/>
      <h1>Triển khai sổ bảng điểm lên Sepolia</h1>
      <p className="leading-relaxed text-muted">Chọn ví thử nghiệm có SepoliaETH để trả phí giao dịch.
        Ví ký triển khai sẽ là quản trị viên của sổ.</p>
      <Feedback id="status" status={status}/>
      {!done && <button id="deploy" type="button" className="button primary" disabled={busy} onClick={deploy}>
        {busy ? "Đang xử lý…" : hash ? <><RotateCw/>Kiểm tra lại giao dịch đã gửi</> : "Ký triển khai bằng MetaMask"}
      </button>}
    </section>
  </main>;
}

createRoot(document.getElementById("root")).render(<DeployWallet/>);
