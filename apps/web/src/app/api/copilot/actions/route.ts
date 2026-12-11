import { availableActions, proposeAction } from "@/lib/copilot/actions";
import { actionBody, actionRequest } from "@/lib/copilot/actions-http";
import { ActionError, isActionKind, isResourceId } from "@/lib/copilot/actions-policy";

export async function GET(request: Request) {
  return actionRequest(request, "read", async userId => {
    const id = new URL(request.url).searchParams.get("deploymentId");
    if (!isResourceId(id)) throw new ActionError(400, "Select a deployment.");
    return { options: await availableActions(userId, id) };
  });
}

export async function POST(request: Request) {
  return actionRequest(request, "propose", async userId => {
    const { deploymentId, sourceDeploymentId, action } = await actionBody(request, ["deploymentId", "sourceDeploymentId", "action"]);
    if (!isResourceId(deploymentId) || !isResourceId(sourceDeploymentId) || !isActionKind(action)) {
      throw new ActionError(400, "Select an available deployment action.");
    }
    return { proposal: await proposeAction(userId, { deploymentId, sourceDeploymentId, action }) };
  }, 201);
}
