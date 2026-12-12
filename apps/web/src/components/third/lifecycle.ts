export const lifecycle = [
  { name: "Connect", title: "Pin the source.", body: "Connect a GitHub repository and build from a branch or exact revision.", kind: "Git checkout" },
  { name: "Build", title: "Assemble the image.", body: "A queue-backed worker builds your Docker image and records the output.", kind: "Docker build" },
  { name: "Deploy", title: "Bring it online.", body: "CloudScale starts the workload and checks its health before promoting an eligible release.", kind: "Workload health" },
  { name: "Observe", title: "See what ran.", body: "Follow the deployment logs, status, duration and available workload samples.", kind: "Operational evidence" },
  { name: "Understand", title: "Investigate a failure.", body: "The optional local Copilot cites the authorized deployment evidence behind its diagnosis.", kind: "Local inference" },
  { name: "Recover", title: "Review a recovery.", body: "Approve a rebuild at a known revision when the GitHub production deployment is eligible.", kind: "Explicit approval" },
] as const;
