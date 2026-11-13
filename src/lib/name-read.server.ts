import { z } from "zod";
import { callModel } from "./ai/call-model.server";
import { MARKING_MODELS } from "./ai/profiles";

const PROMPT = `This is the top of the front page of a school test. Read the student's name handwritten in the name box or on the name line.
Copy the name exactly as written, including an initial written for a surname. Ignore the printed title, school name, class and any other printed text.
If no name is written, or you cannot read it, return an empty name.
Return only JSON: {"name":""}`;

const schema = z.object({ name: z.string().nullable().optional().transform((v) => (v ?? "").trim().slice(0, 80)) });

/** Reads the handwritten name on one strip. Only the strip is sent; nothing is stored or logged. */
export async function readName(teacherId: string, base64: string): Promise<string> {
  const out = await callModel({
    teacherId, kind: "read_name", role: "Name reader", model: MARKING_MODELS.nameReader,
    system: "You read a handwritten name for a teacher. Reply with JSON only.",
    parts: [{ type: "text", text: PROMPT }, { type: "image", base64, mime: "image/jpeg" }],
    schema, maxTokens: 100,
  });
  return out.name;
}
