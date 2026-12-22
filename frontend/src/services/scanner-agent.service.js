const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || "").replace(/\/+$/, "");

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

export async function getScannerEnrollmentToken() {
  const response = await fetch(`${API_BASE_URL}/api/scanner/auth-token`, {
    method: "POST",
    credentials: "include",
    cache: "no-store",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({}),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.token) {
    const error = new Error(data.message || `ตรวจสอบสิทธิ์ไม่สำเร็จ (HTTP ${response.status})`);
    error.status = response.status;
    error.data = data;
    throw error;
  }
  return data.token;
}

export async function scannerRequest(path, options = {}) {
  const { enrollmentToken, ...fetchOptions } = options;
  const headers = new Headers(fetchOptions.headers || {});
  if (enrollmentToken) headers.set("X-Scanner-Enrollment-Token", enrollmentToken);

  if (fetchOptions.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const response = await fetch(`${SCANNER_AGENT_URL}${path}`, {
    ...fetchOptions,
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
  const enrollmentToken = await getScannerEnrollmentToken();
  await scannerRequest("/api/scanner/enroll/cancel", {
    method: "POST",
    enrollmentToken,
  });

  return scannerRequest("/api/scanner/enroll/start", {
    method: "POST",
    enrollmentToken,
    body: JSON.stringify({
      user_id: userId,
      fingerprint_type: fingerprintType,
    }),
  });
}

export function verifyStudentFingerprint() {
  return scannerRequest("/api/scanner/verify-student", {
    method: "POST",
  });
}
