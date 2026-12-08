// Browser side: the owner password, remembered on this device after she enters it once.
// The server routes for messages, the AI and enquiries all ask for it (see lib/ownerAuth.ts).
const KEY = "khana-khata:owner-password";

export function ownerPassword(): string | null {
  try {
    return localStorage.getItem(KEY) ?? sessionStorage.getItem(KEY); // older versions kept it per tab
  } catch {
    return null;
  }
}

export function saveOwnerPassword(password: string): void {
  try {
    localStorage.setItem(KEY, password);
  } catch {}
}

export function forgetOwnerPassword(): void {
  try {
    localStorage.removeItem(KEY);
    sessionStorage.removeItem(KEY);
  } catch {}
}

export function ownerHeaders(): Record<string, string> {
  const password = ownerPassword();
  return password ? { "x-owner-password": password } : {};
}
