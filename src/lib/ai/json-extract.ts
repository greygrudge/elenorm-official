/**
 * Utility that safely extracts a JSON object from a possibly-messy AI response.
 *
 * Shared TypeScript module.
 */
// Robust JSON extractor for LLM output.
// Handles: ```json fences, plain ``` fences, mixed preamble/postamble,
// nested braces, trailing commas, and truncated (missing-close-brace) output.
//
// Returns the parsed value or null. Never throws.
export function extractJson<T = unknown>(text: string): T | null {
  if (!text) return null;
  const cleaned = stripFences(text).trim();

  // Fast path: entire cleaned string is valid JSON.
  const direct = tryParse<T>(cleaned);
  if (direct !== undefined) return direct;

  // Scan for the first balanced { ... } or [ ... ] block, ignoring braces
  // that appear inside string literals.
  const block = findFirstJsonBlock(cleaned);
  if (block) {
    const parsed = tryParse<T>(block);
    if (parsed !== undefined) return parsed;
    // Repair trailing commas: ",}" or ",]" -> "}" or "]".
    const repaired = block.replace(/,(\s*[}\]])/g, "$1");
    const repairedParsed = tryParse<T>(repaired);
    if (repairedParsed !== undefined) return repairedParsed;
  }

  // Truncated output: greedy from first "{" to end, add missing closers.
  const start = cleaned.indexOf("{");
  if (start >= 0) {
    const tail = closeUnbalanced(cleaned.slice(start));
    const parsed = tryParse<T>(tail);
    if (parsed !== undefined) return parsed;
    const repaired = tail.replace(/,(\s*[}\]])/g, "$1");
    const repairedParsed = tryParse<T>(repaired);
    if (repairedParsed !== undefined) return repairedParsed;
  }

  return null;
}

function tryParse<T>(s: string): T | undefined {
  try {
    return JSON.parse(s) as T;
  } catch {
    return undefined;
  }
}

function stripFences(text: string): string {
  // Strip a single leading ```json / ``` fence and matching trailing ```.
  let out = text.trim();
  const fence = out.match(/^```(?:json|JSON)?\s*\n?([\s\S]*?)\n?```$/);
  if (fence) return fence[1].trim();
  // Also strip an unmatched leading fence.
  out = out.replace(/^```(?:json|JSON)?\s*/i, "").replace(/\s*```$/, "");
  return out;
}

function findFirstJsonBlock(text: string): string | null {
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c !== "{" && c !== "[") continue;
    const end = matchClose(text, i);
    if (end > i) return text.slice(i, end + 1);
  }
  return null;
}

// Returns index of matching close bracket for open at `start`, or -1.
function matchClose(text: string, start: number): number {
  const open = text[start];
  const close = open === "{" ? "}" : "]";
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inStr) {
      if (esc) {
        esc = false;
        continue;
      }
      if (ch === "\\") {
        esc = true;
        continue;
      }
      if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') {
      inStr = true;
      continue;
    }
    if (ch === open) depth++;
    else if (ch === close) {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

// Best-effort: close any still-open braces/brackets on a truncated JSON tail.
function closeUnbalanced(text: string): string {
  const stack: string[] = [];
  let inStr = false;
  let esc = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inStr) {
      if (esc) {
        esc = false;
        continue;
      }
      if (ch === "\\") {
        esc = true;
        continue;
      }
      if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') {
      inStr = true;
      continue;
    }
    if (ch === "{") stack.push("}");
    else if (ch === "[") stack.push("]");
    else if (ch === "}" || ch === "]") stack.pop();
  }
  let out = text;
  if (inStr) out += '"';
  while (stack.length) out += stack.pop();
  return out;
}
