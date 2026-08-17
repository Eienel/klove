import { timingSafeEqual } from "node:crypto";

function safeEqual(left: string, right: string): boolean {
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);
  return leftBuffer.length === rightBuffer.length && timingSafeEqual(leftBuffer, rightBuffer);
}

export function canClaimAuthority(
  authorizationHeader: string | undefined,
  requestedAuthority: number,
  configuredToken = process.env.INGESTION_ADMIN_TOKEN,
): boolean {
  if (requestedAuthority === 0) return true;
  if (!configuredToken || !authorizationHeader?.startsWith("Bearer ")) return false;
  return safeEqual(authorizationHeader.slice("Bearer ".length), configuredToken);
}
