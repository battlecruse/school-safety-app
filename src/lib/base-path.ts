/** Site prefix such as `/school-safety-app`. Empty when the app is served from the domain root. */
export function basePath() {
  const raw = (process.env.NEXT_PUBLIC_BASE_PATH || "").trim();
  if (!raw || raw === "/") return "";
  const prefixed = raw.startsWith("/") ? raw : `/${raw}`;
  return prefixed.replace(/\/$/, "");
}

/** Prefix a root-relative public path. `/` stays `/` at the domain root and becomes `/school-safety-app/` under a project site. */
export function withBase(path: string) {
  const normalized = path.startsWith("/") ? path : `/${path}`;
  const base = basePath();
  if (normalized === "/") return base ? `${base}/` : "/";
  return `${base}${normalized}`;
}
