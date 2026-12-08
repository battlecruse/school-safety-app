export function isSchoolOwner(email: string, adminEmail: string) {
  const me = email.trim().toLowerCase();
  const admin = adminEmail.trim().toLowerCase();
  return Boolean(me) && me === admin;
}

export function canOpenAdminTab(adminMode: boolean) {
  return adminMode;
}

export function adminSessionActive(raw: string | null, now = Date.now()) {
  const until = Number(raw || "");
  return Number.isFinite(until) && until > now;
}
