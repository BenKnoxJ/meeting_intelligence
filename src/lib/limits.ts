// Input caps shared by the API routes and the interface, so the two can
// never drift apart.
export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
export const MAX_QUESTION_CHARS = 1000;

// Checked against the Content-Length header before a body is read, so an
// honest oversized upload is refused up front. The header is advisory; the
// parsed size check is the backstop. Slack covers multipart framing.
export function declaredOversized(contentLength: string | null): boolean {
  const declared = Number(contentLength);
  return Number.isFinite(declared) && declared > MAX_UPLOAD_BYTES + 64 * 1024;
}
