import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { AlertCircle, LoaderCircle } from "lucide-react";
import { getQRByToken } from "../api/qr.api";

export default function QRScan() {
  const { token } = useParams();
  const navigate = useNavigate();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    const checkQR = async () => {
      try {
        const qr = await getQRByToken(token);
        if (!active) return;
        if (qr.status === "disabled") {
          setError("This QR code has been disabled.");
          return;
        }
        if (qr.status === "unassigned") {
          navigate(`/mr-login?qrToken=${encodeURIComponent(token)}`, { replace: true });
          return;
        }
        if (qr.status === "assigned" && qr.assignedByMr) {
          navigate(`/mr-login?qrToken=${encodeURIComponent(token)}`, { replace: true });
          return;
        }
        setError("This QR code has an invalid assignment state.");
      } catch (requestError) {
        if (active) setError(requestError.message || "Unable to verify this QR code. Please try again.");
      } finally {
        if (active) setLoading(false);
      }
    };
    if (token) checkQR();
    else { setError("QR token is missing."); setLoading(false); }
    return () => { active = false; };
  }, [token, navigate]);

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-5">
      <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-7 text-center shadow-sm">
        {loading ? (
          <>
            <LoaderCircle className="mx-auto h-9 w-9 animate-spin text-orange-500" />
            <h1 className="mt-4 text-lg font-bold text-slate-800">Checking QR code</h1>
            <p className="mt-2 text-sm text-slate-500">Please wait while we verify your QR code.</p>
          </>
        ) : error ? (
          <>
            <AlertCircle className="mx-auto h-9 w-9 text-red-500" />
            <h1 className="mt-4 text-lg font-bold text-slate-800">Unable to continue</h1>
            <p className="mt-2 text-sm text-red-600">{error}</p>
          </>
        ) : null}
      </div>
    </main>
  );
}
