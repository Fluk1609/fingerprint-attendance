const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || "").replace(/\/+$/, "");

let currentAdmin; // undefined = not checked, null = signed out
let loginWaiters = [];

export function setAdminSession(admin) {
  currentAdmin = admin || null;
  if (currentAdmin) {
    const waiters = loginWaiters;
    loginWaiters = [];
    waiters.forEach(({ resolve }) => resolve());
  }
}

export function getAdminSession() { return currentAdmin ?? null; }

export async function loadAdminSession() {
  await checkAdminSession();
  return getAdminSession();
}

async function checkAdminSession() {
  if (currentAdmin !== undefined) return Boolean(currentAdmin);
  try {
    const response = await fetch(`${API_BASE_URL}/api/admin/auth/me`, {
      method: "GET", credentials: "include", cache: "no-store"
    });
    const data = await response.json().catch(() => ({}));
    setAdminSession(response.ok ? data.admin : null);
    return Boolean(currentAdmin);
  } catch {
    setAdminSession(null);
    return false;
  }
}

function waitForAdminLogin() {
  return new Promise((resolve, reject) => {
    loginWaiters.push({ resolve, reject });
    window.dispatchEvent(new CustomEvent("admin:login-required"));
  });
}

export function cancelAdminLogin() {
  const waiters = loginWaiters;
  loginWaiters = [];
  waiters.forEach(({ reject }) => reject(new Error("ยกเลิกการเข้าสู่ระบบ")));
}

// Call this only for actions that change data. If signed out, it opens the shared
// login dialog and resumes the original request after successful login.
export async function adminFetch(url, options = {}) {
  const authenticated = await checkAdminSession();
  if (!authenticated) await waitForAdminLogin();
  return fetch(url, { ...options, credentials: "include" });
}

export { API_BASE_URL };
