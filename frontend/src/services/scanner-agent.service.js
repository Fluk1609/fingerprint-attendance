const SCANNER_AGENT_URL = (
  import.meta.env.VITE_SCANNER_AGENT_URL || "http://127.0.0.1:5001"
).replace(/\/+$/, "");

async function parseResponse(response) {
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(
      data.message || `Scanner Agent ตอบกลับ HTTP ${response.status}`
    );
    error.status = response.status;
    error.data = data;
    throw error;
  }
  return data;
}

export async function scannerRequest(path, options = {}) {
  const headers = new Headers(options.headers || {});

  if (options.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const response = await fetch(`${SCANNER_AGENT_URL}${path}`, {
    ...options,
    headers,
    cache: "no-store",
  });
  return parseResponse(response);
}

export function getScannerHealth() {
  return scannerRequest("/api/scanner/health");
}

export function getScannerAgentUrl() {
  return SCANNER_AGENT_URL;
}

export async function restartEnrollment(userId, fingerprintType = "primary") {
  await scannerRequest("/api/scanner/enroll/cancel", {
    method: "POST",
  });

  return scannerRequest("/api/scanner/enroll/start", {
    method: "POST",
    body: JSON.stringify({
      user_id: userId,
      fingerprint_type: fingerprintType,
    }),
  });
}