import { useEffect, useState } from "react";
import { Campus } from "./pages/Campus.jsx";
import { AppShell } from "./components/layout/AppShell.jsx";
import { PrintTranscript } from "./components/print/PrintTranscript.jsx";
import { HistoryPage } from "./pages/history/HistoryPage.jsx";
import { IssuePage } from "./pages/issue/IssuePage.jsx";
import { VerifyPage } from "./pages/verify/VerifyPage.jsx";
import { isShareCode } from "#shared/shareCode.js";
import { officeRequest } from "./services/office.js";
import { OfficeLogin } from "./pages/auth/OfficeLogin.jsx";
import { WalletSetup } from "./pages/accounts/WalletSetup.jsx";
import { RegistrarPage } from "./pages/accounts/RegistrarPage.jsx";
import { OfficeRecords } from "./pages/records/OfficeRecords.jsx";
import { useChain } from "./hooks/useChain.js";
import { useTranscriptPrint } from "./hooks/useTranscriptPrint.js";

const isLive = import.meta.env.MODE !== "demo";

export function App() {
  const [query] = useState(() => new URLSearchParams(window.location.search));
  const autoFingerprint = query.get("f") ?? "";
  const [fragment, setFragment] = useState(() => window.location.hash.slice(1));
  const shareCode = isShareCode(fragment) ? fragment : "";
  const [requestedRoute, setRoute] = useState(() => (autoFingerprint || shareCode ? "verify" : "issue"));
  const [writing, setWriting] = useState(false);
  const [issuances, setIssuances] = useState(0);
  const [correction, setCorrection] = useState(null);
  const [staff, setStaff] = useState(undefined);
  const [officeError, setOfficeError] = useState("");
  const { chain, connectionError, account, selectedPermission, walletMismatch, connectingLive,
    walletError, handleConnectMetaMask } = useChain(isLive, staff);
  const { printData, preparePrint, clearPrint } = useTranscriptPrint(chain);

  useEffect(() => {
    let current = true;
    let retry;
    function clearSession() {
      clearTimeout(retry);
      setStaff(null);
      setIssuances(0);
      setCorrection(null);
      clearPrint();
    }
    window.addEventListener("office-session-expired", clearSession);
    // Giữ cookie khi máy chủ tạm thời không phản hồi và khôi phục phiên sau khi có kết nối.
    async function restoreSession() {
      try {
        const session = await officeRequest("session");
        if (current) setStaff(existing => existing ?? session);
      } catch (error) {
        if (!current) return;
        setStaff(existing => existing ?? null);
        if (isLive && error.status !== 401 && error.status !== 403) retry = setTimeout(restoreSession,30000);
      }
    }
    void restoreSession();
    return () => {
      clearTimeout(retry);
      current = false;
      window.removeEventListener("office-session-expired", clearSession);
    };
  }, []);

  async function logout() {
    setOfficeError("");
    try {
      await officeRequest("logout", {});
      setStaff(null);
      setIssuances(0);
      setRoute("login");
      setCorrection(null);
      clearPrint();
    } catch (error) {
      setOfficeError(error.message);
    }
  }

  useEffect(() => {
    function updateShare() {
      const code = window.location.hash.slice(1);
      setFragment(code);
      if (isShareCode(code)) setRoute("verify");
    }
    window.addEventListener("hashchange", updateShare);
    return () => window.removeEventListener("hashchange", updateShare);
  }, []);

  const showIssue = Boolean(staff && !staff.pending);
  const manageRegistrars = Boolean(showIssue && staff.wallet && staff.wallet === chain?.administrator);
  const needsLogin = !staff && (requestedRoute === "wallet" || requestedRoute === "issue" || requestedRoute === "registrars" ||
    (requestedRoute === "students" || (isLive && ["records","history"].includes(requestedRoute))));
  const setup = staff?.pending && ["wallet", "issue", "registrars", "students", "records", "history"].includes(requestedRoute);
  const route = setup ? "wallet" : needsLogin ? "login" : requestedRoute === "registrars" && !manageRegistrars ? "verify" : requestedRoute;
  const networkLabel = chain
    ? `Đã kết nối · Chain ${chain.config.chainId}`
    : connectionError ? "Chưa kết nối" : "Đang kết nối";

  return (
    <>
      <AppShell route={route} onRouteChange={setRoute} showIssue={showIssue} manageRegistrars={manageRegistrars}
        networkLabel={networkLabel} connected={Boolean(chain)}
        account={account}
        isLive={isLive} connectingLive={connectingLive} staff={staff} writing={writing}
        walletError={officeError || walletError}
        walletMismatch={walletMismatch} onChooseWallet={() => handleConnectMetaMask(true)}
        onLogout={logout} onConnectMetaMask={() => handleConnectMetaMask()}>
        {["students","portal","batch","explorer"].includes(route) &&
          <Campus key={route} route={route} chain={chain}
            manageStudents={manageRegistrars} onPrint={preparePrint} />}
        {route === "login" && <OfficeLogin navigate={setRoute} loading={staff === undefined} onLogin={(session) => {
          setStaff(session);
          setRoute("issue");
        }} />}
        {setup && <WalletSetup key={account} staff={staff} account={account} administrator={chain?.administrator}
          onSession={(session) => { setStaff(session); setRoute("issue"); }}
          writing={writing} setWriting={setWriting} connecting={connectingLive} onConnect={handleConnectMetaMask} />}
        {manageRegistrars && route === "registrars" && <RegistrarPage chain={chain} account={account}
          writing={writing} setWriting={setWriting} />}
        {showIssue && <IssuePage manageStudents={manageRegistrars} active={route === "issue"} chain={chain} connectionError={connectionError}
          account={account} permission={selectedPermission} writing={writing} setWriting={setWriting}
          correction={correction} onCancelCorrection={() => setCorrection(null)}
          onIssued={() => setIssuances((count) => count + 1)}
          onPrintReady={preparePrint} />}
        <VerifyPage active={route === "verify"} chain={chain} connectionError={connectionError}
          autoFingerprint={autoFingerprint} autoRegistryId={query.get("r")} autoShareCode={shareCode}
          onPrintReady={preparePrint} />
        {(!isLive || showIssue) && <HistoryPage active={route === "history"} chain={chain} connectionError={connectionError}
          account={walletMismatch ? "" : account} mayIssue={Boolean(selectedPermission?.allowed)} writing={writing}
          onCorrect={(record) => { setCorrection(record); setRoute("issue"); }}
          setWriting={setWriting} issuances={issuances} />}
        {isLive && showIssue && <OfficeRecords key={staff.wallet} chain={chain} account={walletMismatch ? "" : account}
          writing={writing} setWriting={setWriting} onIssued={() => setIssuances(count => count + 1)} admin={manageRegistrars} active={route === "records"} issuances={issuances} wallet={staff.wallet} />}
      </AppShell>
      <PrintTranscript data={printData} />
    </>
  );
}
