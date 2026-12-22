const API_BASE_URL = (import.meta.env.VITE_API_URL || "").replace(/\/$/, "");
const API_HEADERS = { Accept: "application/json", "ngrok-skip-browser-warning": "true" };

export const getQRByToken = async (token) => {
  const response = await fetch(`${API_BASE_URL}/api/qr/${encodeURIComponent(token)}?t=${Date.now()}`, {
    method: "GET",
    headers: API_HEADERS,
    cache: "no-store",
  });
  let data;
  try { data = await response.json(); }
  catch { throw new Error("The server returned an invalid response."); }
  if (!response.ok || !data?.success) {
    const error = new Error(data?.message || "Unable to verify QR code.");
    error.status = response.status;
    throw error;
  }
  return data.qr;
};
