import { MonitoringConsole } from "@/components/cloudscale/MonitoringConsole";

export default async function LogsPage({ searchParams }: { searchParams: Promise<{ deploymentId?: string }> }) {
  const { deploymentId } = await searchParams;
  return <MonitoringConsole view="logs" deploymentId={typeof deploymentId === "string" ? deploymentId : undefined} />;
}
