import { findPersonByEmail, personHasEmail } from "./accounts";

export function isSchoolOwner(
  email: string,
  adminEmail: string,
  people?: { email?: string; altEmail?: string }[],
) {
  const me = email.trim().toLowerCase();
  const admin = adminEmail.trim().toLowerCase();
  if (!me) return false;
  if (me === admin) return true;
  if (!people?.length || !admin) return false;
  const owner = findPersonByEmail(people, admin);
  return Boolean(owner && personHasEmail(owner, me));
}

export function canOpenAdminTab(adminMode: boolean) {
  return adminMode;
}

export function adminSessionActive(raw: string | null, now = Date.now()) {
  const until = Number(raw || "");
  return Number.isFinite(until) && until > now;
}
