export const APP_VERSION = process.env.NEXT_PUBLIC_APP_VERSION || "dev";

export function hasRemoteUpdate(current: string, remote: string | undefined) {
  return Boolean(remote && remote !== current);
}
