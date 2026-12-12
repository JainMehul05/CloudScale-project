import type { Source } from "./diagnosis";

export type DockerParserFact = { line: number; instruction: string; citation: string };

// Recognize the worker's terminal Docker error shape. Free-form app output,
// runbooks and model text never become structured observations.
const rejectedInstruction = /^(?:Job|Deployment) failed: BUILDING failed: \(HTTP code 400\) unexpected - dockerfile parse error on line ([1-9]\d{0,5}): unknown instruction: ([A-Z][A-Z0-9_-]{0,64})[ \t]*(?:\r?\n|$)/i;

export function dockerParserFact(sources: readonly Source[]): DockerParserFact | undefined {
  for (const source of sources) {
    if (source.kind !== "log" || !/^FAILED(?:\s|$)/.test(source.title)) continue;
    const match = rejectedInstruction.exec(source.text);
    if (match) return { line: Number(match[1]), instruction: match[2], citation: source.id };
  }
}
