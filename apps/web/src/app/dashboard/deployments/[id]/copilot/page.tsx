import { DashboardLayout } from "@/components/cloudscale/DashboardLayout";
import { DeploymentCopilot } from "@/components/cloudscale/DeploymentCopilot";

export default async function CopilotPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <DashboardLayout title="Deployment Copilot" description="Investigate a release with local inference">
    <DeploymentCopilot deploymentId={id} key={id} />
  </DashboardLayout>;
}
