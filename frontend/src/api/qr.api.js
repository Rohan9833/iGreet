const API_BASE_URL = (import.meta.env.VITE_API_URL || "").replace(/\/$/, "");

const API_HEADERS = {
  Accept: "application/json",
  "ngrok-skip-browser-warning": "true",
};

/**
 * Get or create a persistent device token.
 *
 * IMPORTANT:
 * This token must remain the same for the lifetime of this device/browser.
 * The MR approval is bound to this exact token.
 */
const getDeviceToken = () => {
  let deviceToken = localStorage.getItem("device_token");

  if (!deviceToken) {
    deviceToken = crypto.randomUUID();

    localStorage.setItem("device_token", deviceToken);
  }

  return deviceToken;
};

export const getQRByToken = async (token) => {
  const deviceToken = getDeviceToken();

  const response = await fetch(
    `${API_BASE_URL}/api/qr/${encodeURIComponent(token)}`,
    {
      method: "GET",
      headers: {
        ...API_HEADERS,
        "X-Device-Token": deviceToken,
      },
    },
  );

  let data = null;

  try {
    data = await response.json();
  } catch {
    throw new Error("The server returned an invalid response.");
  }

  if (!response.ok || !data?.success) {
    const error = new Error(
      data?.message || "Unable to verify this QR code.",
    );

    // Keep the backend error code available to QRScan.jsx
    error.code = data?.code;

    throw error;
  }

  return data.qr;
};

/**
 * Send device approval request to the assigned MR.
 */
export const requestDeviceApproval = async (token) => {
  const deviceToken = getDeviceToken();

  const response = await fetch(
    `${API_BASE_URL}/api/qr/request-approval/${encodeURIComponent(token)}`,
    {
      method: "POST",
      headers: {
        ...API_HEADERS,
        "X-Device-Token": deviceToken,
        "Content-Type": "application/json",
      },
    },
  );

  let data = null;

  try {
    data = await response.json();
  } catch {
    throw new Error("The server returned an invalid response.");
  }

  if (!response.ok || !data?.success) {
    const error = new Error(
      data?.message || "Unable to send approval request.",
    );

    error.code = data?.code;

    throw error;
  }

  return data;
};