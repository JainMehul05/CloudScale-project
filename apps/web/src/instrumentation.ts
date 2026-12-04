export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs" && process.env.CLOUDSCALE_OBSERVABILITY === "1") {
    const { startWebTelemetry } = await import("./lib/telemetry");
    startWebTelemetry();
  }
}
