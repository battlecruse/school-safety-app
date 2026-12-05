export function isSchoolOwner(email: string, adminEmail: string) {
  const me = email.trim().toLowerCase();
  const admin = adminEmail.trim().toLowerCase();
  return Boolean(me) && me === admin;
}

export function canOpenAdminTab(adminMode: boolean) {
  return adminMode;
}
