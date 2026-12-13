export const chapters = [
  { id: "connect", name: "Connect", title: "Fix the starting point.", marker: "Git revision", body: "Choose a GitHub repository and the branch or exact revision CloudScale should build." },
  { id: "build", name: "Build", title: "Assemble the image.", marker: "Image layers", body: "The worker builds a Docker image from the source and its Dockerfile. The separated plates illustrate how an image can be layered." },
  { id: "deploy", name: "Deploy", title: "Bring the workload online.", marker: "Runtime container", body: "CloudScale starts the container and checks that it responds before reporting it as healthy." },
  { id: "observe", name: "Observe", title: "Read the running system.", marker: "Telemetry relay", body: "Inspect worker logs, deployment outcomes, available runtime sampling and trace context from the same release." },
  { id: "understand", name: "Understand", title: "Trace the failure to evidence.", marker: "Evidence module", body: "The optional local Copilot cites available release evidence, distinguishes confirmed facts and identifies what remains unknown." },
  { id: "recover", name: "Recover", title: "Approve the next move.", marker: "Approval circuit", body: "Review the exact revision and consequences of an eligible rebuild. A person approves it and the worker checks the resulting workload." },
] as const;

export type ProjectedAnchor = { x: number; y: number; visible: boolean };
export const lastChapter = chapters.length - 1;

export function chapterProgress(positions: number[], scroll: number) {
  const last = positions.length - 1;
  if (last < 1 || scroll <= positions[0]) return 0;
  for (let i = 1; i <= last; i++) {
    if (scroll <= positions[i]) {
      const between = (scroll - positions[i - 1]) / Math.max(1, positions[i] - positions[i - 1]);
      return (i - 1 + between) / last;
    }
  }
  return 1;
}

export function createLivingTimeline() {
  let progress = 0;
  const listeners = new Set<() => void>();
  return {
    read: () => progress,
    write(next: number) {
      if (progress === next) return;
      progress = next;
      listeners.forEach(listener => listener());
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}

export type LivingTimeline = ReturnType<typeof createLivingTimeline>;
