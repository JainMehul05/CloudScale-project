import { z } from "zod";

const sentence = z.string().trim().min(1).max(440);
export const diagnosisSchema = z.object({
  summary: sentence,
  certainty: z.enum(["supported", "possible", "insufficient"]),
  findings: z.array(z.object({ text: sentence, citation: z.string().regex(/^E[1-9][0-9]?$/) }).strict()).max(4),
  nextSteps: z.array(sentence).max(4),
  missing: z.array(sentence).max(3),
}).strict();
export type Diagnosis = z.infer<typeof diagnosisSchema>;

// Ollama's constrained decoder uses the same field and array limits as the response validator.
const textField = { type: "string", minLength: 1, maxLength: 440 };
export const diagnosisJsonSchema = {
  type: "object", additionalProperties: false, required: ["summary", "certainty", "findings", "nextSteps", "missing"],
  properties: {
    summary: textField, certainty: { enum: ["supported", "possible", "insufficient"], type: "string" },
    findings: { type: "array", maxItems: 4, items: { type: "object", additionalProperties: false,
      required: ["text", "citation"], properties: { text: textField, citation: { type: "string", pattern: "^E[1-9][0-9]?$" } } } },
    nextSteps: { type: "array", maxItems: 4, items: textField }, missing: { type: "array", maxItems: 3, items: textField },
  },
};
