export function workloadUrl(deployment: { id: string; liveUrl: string | null; status?: string; retirementReason?: string | null }) {
  if (deployment.retirementReason || (deployment.status && deployment.status !== "RUNNING")) return null;
  const url = deployment.liveUrl;
  if (url && /^http:\/\/localhost:\d+\/?$/.test(url) && /^[a-f0-9-]{36}$/i.test(deployment.id)) {
    return url.replace("://localhost:", `://${deployment.id}.localhost:`);
  }
  return url;
}
