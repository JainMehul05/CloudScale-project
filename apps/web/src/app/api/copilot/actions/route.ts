import { observeRoute } from "@/lib/telemetry";
import { availableActions, proposeAction } from "@/lib/copilot/actions";
import { actionBody, actionRequest } from "@/lib/copilot/actions-http";
import { ActionError, isActionKind, isResourceId } from "@/lib/copilot/actions-policy";

export const GET = observeRoute("/api/copilot/actions", "GET", async (request: Request) => {
  return actionRequest(request, "read", async userId => {
    const id = new URL(request.url).searchParams.get("deploymentId");
    if (!isResourceId(id)) throw new ActionError(400, "Select a deployment.");
    return { options: await availableActions(userId, id) };
  });
});

export const POST = observeRoute("/api/copilot/actions", "POST", async (request: Request) => {
  return actionRequest(request, "propose", async userId => {
    const { deploymentId, sourceDeploymentId, action } = await actionBody(request, ["deploymentId", "sourceDeploymentId", "action"]);
    if (!isResourceId(deploymentId) || !isResourceId(sourceDeploymentId) || !isActionKind(action)) {
      throw new ActionError(400, "Select an available deployment action.");
    }
    return { proposal: await proposeAction(userId, { deploymentId, sourceDeploymentId, action }) };
  }, 201);
});
