import { useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { AlertCircle, CheckCircle2, LoaderCircle } from "lucide-react";
import {
  getQRByToken,
  requestDeviceApproval,
} from "../api/qr.api";

export default function QRScan() {
  const { token } = useParams();
  const navigate = useNavigate();

  const checkedToken = useRef(null);
  const pollTimer = useRef(null);

  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [requestingApproval, setRequestingApproval] = useState(false);
  const [approvalSent, setApprovalSent] = useState(false);

  /**
   * Check the QR/device authorization.
   */
  const checkQR = async () => {
    try {
      setError("");

      const qr = await getQRByToken(token);

      // Device is now approved.
      if (qr.status === "assigned" && qr.assignedByMr && !qr.doctor) {
        navigate(`/mr?qrToken=${encodeURIComponent(token)}`, { replace: true });
        return true;
      }

      if (qr.status === "assigned" && qr.doctor) {
        navigate(`/doctor?qrToken=${encodeURIComponent(token)}`, {
          replace: true,
        });
        return true;
      }

      if (qr.status === "unassigned") {
        navigate(`/mr-login?qrToken=${encodeURIComponent(token)}`, {
          replace: true,
        });
        return true;
      }

      if (qr.status === "disabled") {
        setError("This QR code has been disabled.");
        return true;
      }

      setError("This QR code has an invalid assignment state.");
      return true;
    } catch (requestError) {
      console.error("QR verification failed:", requestError);

      if (
        requestError.code === "DEVICE_APPROVAL_PENDING" ||
        requestError.message?.toLowerCase().includes("approval")
      ) {
        setPending(true);
        return false;
      }

      setError(
        requestError.message ||
          "Unable to verify this QR code. Please try again.",
      );

      return true;
    }
  };

  /**
   * Initial QR check.
   */
  useEffect(() => {
    if (!token || checkedToken.current === token) {
      return;
    }

    checkedToken.current = token;

    checkQR();
  }, [token]);

  /**
   * Ask the assigned MR to approve this device.
   */
  const handleRequestApproval = async () => {
    if (!token || requestingApproval) {
      return;
    }

    try {
      setRequestingApproval(true);
      setError("");

      await requestDeviceApproval(token);

      setApprovalSent(true);
      setPending(true);

      /*
       * Start checking periodically.
       *
       * The same device token is sent every time because
       * qr.api.js stores it in localStorage.
       */
      pollTimer.current = setInterval(async () => {
        const approved = await checkQR();

        if (approved) {
          clearInterval(pollTimer.current);
          pollTimer.current = null;
        }
      }, 5000);
    } catch (requestError) {
      console.error("Approval request failed:", requestError);

      setError(
        requestError.message ||
          "Unable to send the approval request. Please try again.",
      );
    } finally {
      setRequestingApproval(false);
    }
  };

  /**
   * Cleanup polling when leaving the page.
   */
  useEffect(() => {
    return () => {
      if (pollTimer.current) {
        clearInterval(pollTimer.current);
        pollTimer.current = null;
      }
    };
  }, []);

  if (error) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#f8fafb] px-5">
        <section className="w-full max-w-md rounded-2xl bg-white p-8 text-center shadow-[0_20px_60px_rgba(24,45,69,0.10)]">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-red-50 text-red-500">
            <AlertCircle className="h-7 w-7" />
          </div>

          <h1 className="mt-5 text-xl font-bold text-[#11233d]">
            QR verification failed
          </h1>

          <p className="mt-2 text-sm leading-6 text-slate-500">
            {error}
          </p>

          <button
            type="button"
            onClick={checkQR}
            className="mt-6 rounded-xl bg-[#f28c28] px-6 py-3 text-sm font-semibold text-white transition hover:bg-[#df7c1c]"
          >
            Try Again
          </button>
        </section>
      </main>
    );
  }

  if (pending) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#f8fafb] px-5">
        <section className="w-full max-w-md rounded-2xl bg-white p-8 text-center shadow-[0_20px_60px_rgba(24,45,69,0.10)]">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-orange-50 text-orange-500">
            {approvalSent ? (
              <CheckCircle2 className="h-8 w-8" />
            ) : (
              <AlertCircle className="h-8 w-8" />
            )}
          </div>

          <h1 className="mt-5 text-2xl font-bold text-[#11233d]">
            Access Pending Approval
          </h1>

          <p className="mt-3 text-sm leading-6 text-slate-500">
            This device needs approval from the assigned MR before you can
            access this QR code.
          </p>

          {!approvalSent ? (
            <button
              type="button"
              onClick={handleRequestApproval}
              disabled={requestingApproval}
              className="mt-7 flex w-full items-center justify-center gap-2 rounded-xl bg-[#f28c28] px-6 py-3.5 text-sm font-semibold text-white transition hover:bg-[#df7c1c] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {requestingApproval ? (
                <>
                  <LoaderCircle className="h-5 w-5 animate-spin" />
                  Sending Request...
                </>
              ) : (
                "Request Approval"
              )}
            </button>
          ) : (
            <div className="mt-7 rounded-xl bg-orange-50 px-5 py-4">
              <p className="text-sm font-medium text-[#11233d]">
                Approval request sent successfully.
              </p>

              <p className="mt-1 text-xs leading-5 text-slate-500">
                Please ask the assigned MR to approve this device. This page
                will automatically continue once access is approved.
              </p>
            </div>
          )}

          <div className="mt-5 flex items-center justify-center gap-2 text-xs text-slate-400">
            <LoaderCircle className="h-4 w-4 animate-spin" />
            Waiting for approval...
          </div>
        </section>
      </main>
    );
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#f8fafb]">
      <div className="text-center">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-orange-50 text-orange-500">
          <LoaderCircle className="h-7 w-7 animate-spin" />
        </div>

        <h1 className="mt-5 text-lg font-semibold text-[#11233d]">
          Checking your QR code...
        </h1>

        <p className="mt-1 text-sm text-slate-500">
          Please wait a moment.
        </p>
      </div>
    </main>
  );
}