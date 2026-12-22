export const API_BASE_URL = (
  import.meta.env.VITE_API_URL || ""
).replace(/\/$/, "");

/**
 * Add ngrok's browser-warning bypass only to media URLs served through ngrok.
 * Localhost/LAN URLs are returned unchanged.
 */
export const buildMediaUrl = (url) => {
  if (!url) return url;

  try {
    const parsed = new URL(url, window.location.origin);
    const hostname = parsed.hostname.toLowerCase();

    const isNgrok =
      hostname === "ngrok.io" ||
      hostname.endsWith(".ngrok.io") ||
      hostname === "ngrok.app" ||
      hostname.endsWith(".ngrok.app") ||
      hostname === "ngrok-free.app" ||
      hostname.endsWith(".ngrok-free.app") ||
      hostname === "ngrok-free.dev" ||
      hostname.endsWith(".ngrok-free.dev");

    if (!isNgrok) return url;

    parsed.searchParams.set("ngrok-skip-browser-warning", "true");

    return parsed.toString();
  } catch {
    return url;
  }
};

export const getNashVideoPreviewUrl = () =>
  buildMediaUrl(
    `${API_BASE_URL}/api/doctor-videos/templates/nash/preview`,
  );

export const API_HEADERS = {
  Accept: "application/json",
  "ngrok-skip-browser-warning": "true",
  "Cache-Control": "no-cache",
};

/**
 * MR authentication
 */
const getMrAuthHeaders = () => {
  const token = localStorage.getItem("igreet_mr_token");

  return token
    ? {
        Authorization: `Bearer ${token}`,
      }
    : {};
};

/**
 * Get or create a persistent device credential.
 *
 * Backend expects:
 * X-Device-Token
 *
 * Backend validation requires the token to be:
 * - a string
 * - minimum 32 characters
 * - maximum 256 characters
 */
const getDeviceToken = () => {
  const STORAGE_KEY = "igreet_device_token";

  // MR login binds this exact credential to the QR on the backend.
  // Never generate a replacement after MR login, or device verification will fail.

  let deviceToken = localStorage.getItem(STORAGE_KEY);

  // Migrate the token key used by earlier MR-login builds so existing
  // registered browsers keep the exact credential already bound to the QR.
  if (!deviceToken) {
    deviceToken = localStorage.getItem("device_token");
    if (deviceToken) localStorage.setItem(STORAGE_KEY, deviceToken);
  }

  if (
    typeof deviceToken === "string" &&
    deviceToken.length >= 32 &&
    deviceToken.length <= 256
  ) {
    return deviceToken;
  }

  /*
   * Generate a strong random browser credential.
   */
  if (window.crypto?.randomUUID) {
    deviceToken = `${window.crypto.randomUUID()}-${window.crypto.randomUUID()}`;
  } else if (window.crypto?.getRandomValues) {
    const bytes = new Uint8Array(32);
    window.crypto.getRandomValues(bytes);

    deviceToken = Array.from(bytes)
      .map((byte) => byte.toString(16).padStart(2, "0"))
      .join("");
  } else {
    /*
     * Fallback for older browsers.
     */
    deviceToken =
      `${Date.now()}-${Math.random()}-${Math.random()}-${Math.random()}`
        .replace(/\./g, "");
  }

  localStorage.setItem(STORAGE_KEY, deviceToken);

  return deviceToken;
};

/**
 * Headers for requests that require:
 * - MR authentication
 * - device credential
 */
const getAuthenticatedHeaders = () => {
  return {
    ...getMrAuthHeaders(),
    "X-Device-Token": getDeviceToken(),
  };
};

/**
 * Register doctor and bind QR to the current browser/device.
 */
export const registerDoctor = async (doctorData) => {
  const response = await fetch(`${API_BASE_URL}/api/doctors/register`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...API_HEADERS,
      ...getAuthenticatedHeaders(),
    },
    body: JSON.stringify(doctorData),
  });

  let data;

  try {
    data = await response.json();
  } catch {
    throw new Error("The server returned an invalid response.");
  }

  if (!response.ok || !data?.success) {
    throw new Error(data?.message || "Unable to register the doctor.");
  }

  return data;
};

/**
 * Get doctor information for a QR token.
 *
 * If the QR is already assigned, backend may require
 * the same device credential used during registration.
 */
export const getDoctorByQRToken = async (token) => {
  const response = await fetch(
    `${API_BASE_URL}/api/doctors/by-qr/${encodeURIComponent(token)}?t=${Date.now()}`,
    {
      method: "GET",
      headers: {
        ...API_HEADERS,
        ...getAuthenticatedHeaders(),
      },
    },
  );

  let data;

  try {
    data = await response.json();
  } catch {
    throw new Error("The server returned an invalid response.");
  }

  if (!response.ok || !data?.success) {
    throw new Error(data?.message || "Unable to load doctor details.");
  }

  return data;
};

/**
 * Create and store a generated greeting card.
 */
export const createDoctorGeneration = async ({
  qrToken,
  template,
  receiverName,
  senderName = "",
  cardBlob,
}) => {
  const formData = new FormData();

  formData.append("qrToken", qrToken);
  formData.append("template", template);
  formData.append("receiverName", receiverName);
  formData.append("senderName", senderName);

  if (cardBlob) {
    formData.append("card", cardBlob, `${template}-card.png`);
  }

  const response = await fetch(`${API_BASE_URL}/api/doctors/generate`, {
    method: "POST",
    headers: {
      ...API_HEADERS,
      ...getAuthenticatedHeaders(),
    },
    body: formData,
  });

  let data;

  try {
    data = await response.json();
  } catch {
    throw new Error("The server returned an invalid response.");
  }

  if (!response.ok || !data?.success) {
    const error = new Error(
      data?.message || "Unable to create the generation.",
    );

    error.status = response.status;
    error.credits = data?.credits;
    error.requiredCredits = data?.requiredCredits;

    throw error;
  }

  return data;
};

/**
 * Get generation history for a QR token.
 */
export const getDoctorGenerationsByQRToken = async (token) => {
  const response = await fetch(
    `${API_BASE_URL}/api/doctors/generations/by-qr/${encodeURIComponent(
      token,
    )}?t=${Date.now()}`,
    {
      method: "GET",
      headers: {
        ...API_HEADERS,
        ...getAuthenticatedHeaders(),
      },
    },
  );

  let data;

  try {
    data = await response.json();
  } catch {
    throw new Error("The server returned an invalid response.");
  }

  if (!response.ok || !data?.success) {
    throw new Error(data?.message || "Unable to load generations.");
  }

  return {
    ...data,
    generations: (data.generations || []).map((generation) => ({
      ...generation,

      outputUrl: generation.outputUrl
        ? generation.outputUrl.startsWith("http")
          ? generation.outputUrl
          : `${API_BASE_URL}${generation.outputUrl}`
        : "",

      previewUrl: generation._id
        ? `${API_BASE_URL}/api/doctors/generations/file/${encodeURIComponent(
            generation._id,
          )}`
        : "",

      downloadUrl: generation._id
        ? `${API_BASE_URL}/api/doctors/generations/download/${encodeURIComponent(
            generation._id,
          )}`
        : "",
    })),
  };
};

/**
 * Fetch generated file as a Blob URL.
 */
export const fetchGenerationBlobUrl = async (fileUrl) => {
  if (!fileUrl) {
    throw new Error("Generated file URL is missing.");
  }

  const response = await fetch(buildMediaUrl(fileUrl), {
    method: "GET",
    headers: {
      ...API_HEADERS,
      ...getAuthenticatedHeaders(),
    },
    cache: "no-store",
  });

  if (!response.ok) {
    throw new Error(
      `Unable to load generated file (HTTP ${response.status}).`,
    );
  }

  const blob = await response.blob();

  if (!blob.size) {
    throw new Error("Generated file is empty.");
  }

  return URL.createObjectURL(blob);
};

/**
 * Download generated doctor generation.
 */
export const downloadDoctorGeneration = async (fileUrl, filename) => {
  const blobUrl = await fetchGenerationBlobUrl(fileUrl);

  try {
    const anchor = document.createElement("a");

    anchor.href = blobUrl;
    anchor.download = filename || "igreet-generation.png";

    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
  }
};

/**
 * Get doctor video templates.
 */
export const getDoctorVideoTemplate = async () => {
  const response = await fetch(
    `${API_BASE_URL}/api/doctor-videos/templates?t=${Date.now()}`,
    {
      method: "GET",
      headers: API_HEADERS,
    },
  );

  let data;

  try {
    data = await response.json();
  } catch {
    throw new Error("The server returned an invalid response.");
  }

  if (!response.ok || !data?.success) {
    throw new Error(data?.message || "Unable to load video templates.");
  }

  return data;
};

export const getKidneyVideoPreviewUrl = () =>
  buildMediaUrl(
    `${API_BASE_URL}/api/doctor-videos/templates/kidney/preview`,
  );

export const getEpilepsyVideoPreviewUrl = () =>
  buildMediaUrl(
    `${API_BASE_URL}/api/doctor-videos/templates/epilepsy/preview`,
  );

/**
 * Generate Kidney Day doctor video.
 */
export const generateKidneyVideo = async ({
  qrToken,
  name,
  speciality,
  hospital,
  city,
  inputImage,
}) => {
  const formData = new FormData();

  formData.append("qrToken", qrToken);
  formData.append("name", name);
  formData.append("speciality", speciality);
  formData.append("hospital", hospital);
  formData.append("city", city);

  if (inputImage) {
    formData.append(
      "input_image",
      inputImage,
      inputImage.name || "doctor-photo-kidney.jpg",
    );
  }

  const response = await fetch(
    `${API_BASE_URL}/api/doctor-videos/templates/kidney/generate`,
    {
      method: "POST",
      headers: {
        ...API_HEADERS,
        ...getAuthenticatedHeaders(),
      },
      body: formData,
    },
  );

  let data;

  try {
    data = await response.json();
  } catch {
    throw new Error("The server returned an invalid response.");
  }

  if (!response.ok || !data?.success) {
    const error = new Error(
      data?.message || "Unable to create the Kidney Day doctor video.",
    );

    error.status = response.status;
    error.credits = data?.credits;
    error.requiredCredits = data?.requiredCredits;

    throw error;
  }

  return data;
};

/**
 * Generate Epilepsy doctor video.
 */
export const generateEpilepsyVideo = async ({
  qrToken,
  name,
  speciality,
  hospital,
  city,
  inputImage,
}) => {
  const formData = new FormData();

  formData.append("qrToken", qrToken);
  formData.append("name", name);
  formData.append("speciality", speciality);
  formData.append("hospital", hospital);
  formData.append("city", city);

  if (inputImage) {
    formData.append(
      "input_image",
      inputImage,
      inputImage.name || "doctor-photo-epilepsy.jpg",
    );
  }

  const response = await fetch(
    `${API_BASE_URL}/api/doctor-videos/templates/epilepsy/generate`,
    {
      method: "POST",
      headers: {
        ...API_HEADERS,
        ...getAuthenticatedHeaders(),
      },
      body: formData,
    },
  );

  let data;

  try {
    data = await response.json();
  } catch {
    throw new Error("The server returned an invalid response.");
  }

  if (!response.ok || !data?.success) {
    const error = new Error(
      data?.message || "Unable to create the Epilepsy doctor video.",
    );

    error.status = response.status;
    error.credits = data?.credits;
    error.requiredCredits = data?.requiredCredits;

    throw error;
  }

  return data;
};

/**
 * Generate Nash doctor introduction video.
 */
export const generateNashVideo = async ({
  qrToken,
  name,
  qualification,
  specialization,
  hospital,
  inputImage,
}) => {
  const formData = new FormData();

  formData.append("qrToken", qrToken);
  formData.append("name", name);
  formData.append("qualification", qualification);
  formData.append("specialization", specialization);
  formData.append("hospital", hospital);

  if (inputImage) {
    formData.append(
      "input_image",
      inputImage,
      inputImage.name || "doctor-photo.jpg",
    );
  }

  const response = await fetch(
    `${API_BASE_URL}/api/doctor-videos/templates/nash/generate`,
    {
      method: "POST",
      headers: {
        ...API_HEADERS,
        ...getAuthenticatedHeaders(),
      },
      body: formData,
    },
  );

  let data;

  try {
    data = await response.json();
  } catch {
    throw new Error("The server returned an invalid response.");
  }

  if (!response.ok || !data?.success) {
    const error = new Error(
      data?.message || "Unable to create the doctor introduction video.",
    );

    error.status = response.status;
    error.credits = data?.credits;
    error.requiredCredits = data?.requiredCredits;

    throw error;
  }

  return data;
};