import { observeRoute } from "@/lib/telemetry";
import { actionStatus, decideAction } from "@/lib/copilot/actions";
import { actionBody, actionRequest } from "@/lib/copilot/actions-http";
import { ActionError, isResourceId } from "@/lib/copilot/actions-policy";

type Context = { params: Promise<{ id: string }> };
async function readId(context: Context) {
  const { id } = await context.params;
  if (!isResourceId(id)) throw new ActionError(404, "Resource unavailable.");
  return id;
}
export const GET = observeRoute("/api/copilot/actions/:id", "GET", async (request: Request, context: Context) => {
  return actionRequest(request, "read", async userId => actionStatus(userId, await readId(context)));
});

export const POST = observeRoute("/api/copilot/actions/:id", "POST", async (request: Request, context: Context) => {
  return actionRequest(request, "decide", async userId => {
    const id = await readId(context);
    const { decision, confirmationToken } = await actionBody(request, ["decision", "confirmationToken"]);
    if ((decision !== "approve" && decision !== "reject") || typeof confirmationToken !== "string") {
      throw new ActionError(400, "Review and explicitly approve or reject this proposal.");
    }
    return decideAction(userId, id, decision, confirmationToken);
  });
});
