const ROLE = process.env.ROLE || "discover";
const emit = (o) => process.stdout.write(JSON.stringify(o) + "\n");
const log = (...a) => process.stderr.write(`[${ROLE}] ${a.join(" ")}\n`);

setTimeout(() => { emit({ event: "error", role: ROLE, error: "hard-timeout" }); process.exit(2); }, 220_000).unref();

try {
  if (ROLE === "discover") {
    const { startQVACProvider, stopQVACProvider, close } = await import("@qvac/sdk");
    let res;
    try {
      res = await startQVACProvider({});
    } catch (e) {
      log("provide-without-model failed, retrying with a tiny model:", e?.message ?? e);
      const { loadModel } = await import("@qvac/sdk");
      const { MODELS } = await import("../src/models.js");
      await loadModel({ modelSrc: MODELS.tiny });
      res = await startQVACProvider({});
    }
    emit({ event: "identity", publicKey: res?.publicKey, success: res?.success });
    await stopQVACProvider?.().catch(() => {});
    await close?.().catch(() => {});
    process.exit(0);
  }

  if (ROLE === "provider") {
    const { startHub } = await import("../src/hub/provider.js");
    const { MODELS } = await import("../src/models.js");
    const allow = (process.env.ALLOW || "").split(",").map((s) => s.trim()).filter(Boolean);
    let lastPct = -1;
    const hub = await startHub({
      modelSrc: MODELS[process.env.MODEL || "tiny"],
      allowKeys: allow,
      onProgress: (p) => {
        const pct = Math.floor(p?.percentage ?? 0);
        if (pct !== lastPct) { lastPct = pct; log("load", `${pct}%`); }
      },
    });
    emit({ event: "provider-up", publicKey: hub.publicKey, allow });
    const shutdown = async () => { await hub.stop(); process.exit(0); };
    process.on("SIGTERM", shutdown);
    process.on("SIGINT", shutdown);
    setInterval(() => {}, 1 << 30);
  }

  if (ROLE === "consumer") {
    const { connectToHub, ask } = await import("../src/consumer/client.js");
    const { MODELS } = await import("../src/models.js");
    const timeout = Number(process.env.TIMEOUT || 30000);
    try {
      const modelId = await connectToHub({
        providerPublicKey: process.env.PROVIDER_KEY,
        modelSrc: MODELS[process.env.MODEL || "tiny"],
        fallbackToLocal: false,
        timeout,
      });
      let tokens = 0;
      const text = await ask(modelId, process.env.PROMPT || "Reply with the single word OK.", {
        onToken: () => { tokens++; },
      });
      emit({ event: "result", ok: true, tokens, text: text.slice(0, 160) });
    } catch (err) {
      emit({ event: "refused", ok: false, error: String(err?.message ?? err) });
    }
    process.exit(0);
  }

  if (ROLE === "rag-provider") {
    const { loadModel, startQVACProvider, ragIngest } = await import("@qvac/sdk");
    const { MODELS } = await import("../src/models.js");
    const { CLINIC_GUIDELINES } = await import("../src/hub/guidelines.js");
    let lastPct = -1;
    const modelId = await loadModel({
      modelSrc: MODELS.embeddingsSmall,
      onProgress: (p) => { const pct = Math.floor(p?.percentage ?? 0); if (pct !== lastPct) { lastPct = pct; log("load", `${pct}%`); } },
    });
    await ragIngest({ modelId, workspace: "clinic", documents: CLINIC_GUIDELINES });
    log("ingested", `${CLINIC_GUIDELINES.length} guidelines into workspace 'clinic'`);
    const allow = (process.env.ALLOW || "").split(",").map((s) => s.trim()).filter(Boolean);
    const res = await startQVACProvider({ firewall: { mode: "allow", publicKeys: allow } });
    emit({ event: "provider-up", publicKey: res?.publicKey, allow });
    process.on("SIGTERM", () => process.exit(0));
    setInterval(() => {}, 1 << 30);
  }

  if (ROLE === "rag-consumer") {
    const { loadModel, ragSearch } = await import("@qvac/sdk");
    const { MODELS } = await import("../src/models.js");
    try {
      const modelId = await loadModel({
        modelSrc: MODELS.embeddingsSmall,
        delegate: { providerPublicKey: process.env.PROVIDER_KEY, fallbackToLocal: false, timeout: Number(process.env.TIMEOUT || 60000) },
      });
      const hits = await ragSearch({ modelId, workspace: "clinic", query: process.env.QUERY || "chest pain on warfarin and aspirin", topK: 3 });
      emit({
        event: "rag-result", ok: true, count: (hits || []).length,
        sample: (hits || []).slice(0, 3).map((h) => String(h.content ?? h.text ?? h.document ?? "").slice(0, 70)),
      });
    } catch (err) {
      emit({ event: "rag-failed", ok: false, error: String(err?.message ?? err).slice(0, 300) });
    }
    process.exit(0);
  }
} catch (err) {
  emit({ event: "error", role: ROLE, error: String(err?.stack ?? err) });
  process.exit(1);
}
