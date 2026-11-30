// Codex app-server の JSON-RPC（1 行 1 メッセージ）を読む共通 helper。'{' で始まらない行は無視する。
export function lineReader(stream: ReadableStream<Uint8Array>) {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let pending = "";
  return async function next(timeoutMs: number): Promise<any | null> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const newline = pending.indexOf("\n");
      if (newline >= 0) {
        const line = pending.slice(0, newline);
        pending = pending.slice(newline + 1);
        if (line.startsWith("{")) return JSON.parse(line);
        continue;
      }
      const remaining = deadline - Date.now();
      if (remaining <= 0) throw new Error("app-server response timed out");
      let timer: ReturnType<typeof setTimeout> | undefined;
      const chunk = await Promise.race([
        reader.read(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error("app-server response timed out")), remaining);
        }),
      ]).finally(() => clearTimeout(timer));
      if (chunk.done) return null;
      pending += decoder.decode(chunk.value, { stream: true });
    }
  };
}
