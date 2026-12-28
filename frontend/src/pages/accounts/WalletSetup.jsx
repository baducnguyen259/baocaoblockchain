import { useState } from "react";
import { hexlify, toUtf8Bytes } from "ethers";
import { Feedback, PageIntro } from "../../components/ui/Ui.jsx";
import { getMetaMask, readWalletAccount } from "../../services/chain.js";
import { officeRequest } from "../../services/office.js";

export function WalletSetup({ staff, account, administrator, onSession, writing, setWriting, connecting, onConnect }) {
  const [status, setStatus] = useState(null);
  const adminWallet = !staff.wallet && account && account === administrator;

  async function proceed() {
    if (!staff.wallet && !account) return onConnect();
    setWriting(true);
    setStatus(null);
    try {
      if (staff.wallet) {
        const session = await officeRequest("session");
        if (session.pending) setStatus({ text: "Ví vẫn đang chờ Phòng đào tạo cấp quyền." });
        onSession(session);
        return;
      }
      const provider = getMetaMask();
      const { message } = await officeRequest("wallet", { wallet: account });
      if (await readWalletAccount(provider) !== account) throw new Error("Ví đã thay đổi. Hãy kiểm tra lại.");
      const signature = await provider.request({
        method: "personal_sign", params: [hexlify(toUtf8Bytes(message)), account]
      });
      if (await readWalletAccount(provider) !== account) throw new Error("Ví đã thay đổi. Hãy kiểm tra lại.");
      onSession(await officeRequest("wallet", { wallet: account, signature }));
    } catch (error) {
      setStatus({ text: error.code === 4001 ? "Bạn đã hủy ký liên kết ví." : error.message, tone: "bad" });
    } finally {
      setWriting(false);
    }
  }

  return <section className="page" aria-labelledby="wallet-title">
    <PageIntro id="wallet-title" title={staff.wallet ? "Chờ cấp quyền phát hành" : "Liên kết ví MetaMask"}
      description={staff.wallet
        ? "Phòng đào tạo cần duyệt ví trên Sepolia. Sau khi được duyệt, bạn có thể kiểm tra quyền ngay tại đây."
        : "Chọn ví cá nhân trên Sepolia và ký thông điệp để xác nhận quyền sở hữu. Bước này không tốn phí."} />
    <div className="card form-stack">
      <h2>{staff.wallet ? "Ví đã liên kết" : "Ví đang chọn"}</h2>
      <code className="break-all">{staff.wallet || account || "Chưa kết nối MetaMask"}</code>
      {adminWallet && <p>Đây là ví Phòng đào tạo. Hãy chọn tài khoản MetaMask riêng của giảng viên.</p>}
      <div className="flex flex-wrap gap-3">
        {!staff.wallet && account && <button type="button" className={adminWallet ? "button primary" : "button secondary"}
          disabled={writing || connecting} onClick={() => { setStatus(null); onConnect(true); }}>
          {connecting ? "Đang chọn tài khoản…" : "Chọn tài khoản khác"}
        </button>}
        {!adminWallet && <button type="button" className="button primary" disabled={writing || connecting} onClick={proceed}>
          {writing || connecting ? "Đang xử lý…" : staff.wallet ? "Kiểm tra quyền" : account ? "Ký liên kết ví" : "Kết nối MetaMask"}
        </button>}
      </div>
      <Feedback id="link-status" status={status} />
    </div>
  </section>;
}
