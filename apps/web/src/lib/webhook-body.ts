export class WebhookError extends Error {
  constructor(readonly status: number) {
    super("Webhook request rejected");
  }
}

const maxBytes = 1024 * 1024;

export async function boundedBody(request: Request) {
  if (Number(request.headers.get("content-length")) > maxBytes) throw new WebhookError(413);
  const reader = request.body?.getReader();
  if (!reader) throw new WebhookError(400);
  const parts: Uint8Array[] = [];
  let bytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return Buffer.concat(parts, bytes);
      bytes += value.byteLength;
      if (bytes > maxBytes) {
        await reader.cancel();
        throw new WebhookError(413);
      }
      parts.push(value);
    }
  } finally {
    reader.releaseLock();
  }
}
