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
const createDeviceToken = () => {
  // crypto.randomUUID() is restricted to secure contexts. Local network
  // testing over http://192.168.x.x may not expose it.
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }

  // getRandomValues() also works on ordinary HTTP origins in supported browsers.
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);

    // Set the UUID v4 version and RFC 4122 variant bits.
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;

    const hex = Array.from(bytes, (byte) =>
      byte.toString(16).padStart(2, "0"),
    ).join("");

    return [
      hex.slice(0, 8),
      hex.slice(8, 12),
      hex.slice(12, 16),
      hex.slice(16, 20),
      hex.slice(20),
    ].join("-");
  }

  throw new Error(
    "This browser cannot create a secure device ID. Please use an updated browser.",
  );
};

const getDeviceToken = () => {
  // QR verification and doctor API requests must use the same browser
  // credential; otherwise the approved hash will never match on /doctor.
  const STORAGE_KEY = "igreet_device_token";
  let deviceToken = localStorage.getItem(STORAGE_KEY);

  if (
    typeof deviceToken === "string" &&
    deviceToken.length >= 32 &&
    deviceToken.length <= 256
  ) {
    return deviceToken;
  }

  // Migrate the older QR-only key if it exists.
  const legacyToken = localStorage.getItem("device_token");
  if (
    typeof legacyToken === "string" &&
    legacyToken.length >= 32 &&
    legacyToken.length <= 256
  ) {
    localStorage.setItem(STORAGE_KEY, legacyToken);
    return legacyToken;
  }

  deviceToken = createDeviceToken();
  localStorage.setItem(STORAGE_KEY, deviceToken);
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