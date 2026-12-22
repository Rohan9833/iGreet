import { useMemo } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { getLoggedInMr, logoutMr } from "../api/mrAuth.api";

export default function MrWorkspace() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const mr = useMemo(() => getLoggedInMr(), []);
  const qrToken = params.get("qrToken") || "";

  if (!mr) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
        <section className="rounded-2xl bg-white p-8 text-center shadow-sm">
          <h1 className="text-xl font-bold text-slate-900">MR login required</h1>
          <button className="mt-4 rounded-xl bg-orange-500 px-5 py-3 font-semibold text-white" onClick={() => navigate("/mr-login")}>Go to login</button>
        </section>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-[#f6f9fc] px-4 py-8 font-sans text-[#10233f]">
      <section className="mx-auto max-w-3xl rounded-3xl bg-white p-6 shadow-sm sm:p-9">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-sm font-semibold text-orange-500">MediGreetings</p>
            <h1 className="mt-2 text-3xl font-bold">Welcome, {mr.mrName}</h1>
            <p className="mt-1 text-sm text-slate-500">MR ID: {mr.mrId}</p>
          </div>
          <button onClick={() => { logoutMr(); navigate("/mr-login", { replace: true }); }} className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold">Logout</button>
        </div>
        <div className="mt-8 rounded-2xl bg-orange-50 p-6">
          <p className="text-sm font-semibold text-orange-700">Available credits</p>
          <p className="mt-2 text-4xl font-bold text-[#10233f]">{mr.credits ?? 120}</p>
        </div>
        <div className="mt-6 rounded-2xl border border-emerald-100 bg-emerald-50 p-5">
          <p className="font-semibold text-emerald-800">QR activated successfully</p>
          <p className="mt-1 break-all text-sm text-emerald-700">{qrToken}</p>
          <p className="mt-3 text-sm text-emerald-700">This QR is now linked directly to your MR account. No doctor registration is required.</p>
        </div>
        <p className="mt-6 text-sm text-slate-500">Your MR account and QR are connected. The image/video generation workspace is the next integration step.</p>
      </section>
    </main>
  );
}
