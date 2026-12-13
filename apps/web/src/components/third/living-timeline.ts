export const chapters = [
  { id: "connect", name: "Connect", title: "Choose the source revision.", marker: "Git revision", body: "Select the GitHub repository and revision to build." },
  { id: "build", name: "Build", title: "Assemble the image.", marker: "Image layers", body: "The worker uses the repository’s Dockerfile to assemble a layered image." },
  { id: "deploy", name: "Deploy", title: "Start the workload.", marker: "Runtime container", body: "The worker starts the container and checks that it responds." },
  { id: "observe", name: "Observe", title: "Inspect the running release.", marker: "Telemetry relay", body: "Inspect deployment logs, available runtime samples, and trace context." },
  { id: "understand", name: "Understand", title: "Trace a failure to its evidence.", marker: "Evidence module", body: "The optional Copilot cites release evidence and identifies what remains unknown." },
  { id: "recover", name: "Recover", title: "Approve an eligible rebuild.", marker: "Approval circuit", body: "An operator reviews the revision and approves the rebuild before the worker runs it." },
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
  let entry = 0;
  const listeners = new Set<() => void>();
  return {
    read: () => progress,
    readEntry: () => entry,
    write(next: number, nextEntry = 1) {
      if (progress === next && entry === nextEntry) return;
      progress = next;
      entry = nextEntry;
      listeners.forEach(listener => listener());
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}

export type LivingTimeline = ReturnType<typeof createLivingTimeline>;
