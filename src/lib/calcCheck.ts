/** Pure: check a student's stated answer against their own substitution. */
import { create, addDependencies, subtractDependencies, multiplyDependencies, divideDependencies, powDependencies, unaryMinusDependencies, unaryPlusDependencies, parseDependencies, evaluateDependencies } from "mathjs";

const deps = { addDependencies, subtractDependencies, multiplyDependencies, divideDependencies, powDependencies, unaryMinusDependencies, unaryPlusDependencies, parseDependencies, evaluateDependencies } as unknown as Parameters<typeof create>[0];
const math = create(deps);

export function normaliseSubstitution(s: string): string | null {
  if (/[a-zA-Z]{2,}\s*\(/.test(s)) return null; // functions are not allowed
  let t = s
    .replace(/½/g, "0.5")
    .replace(/²/g, "^2").replace(/³/g, "^3")
    .replace(/[−–]/g, "-")
    .replace(/(\d)\s*[x×X]\s*10\s*\^/g, "$1*10^")
    .replace(/(\d|\))\s*[×xX]\s*(?=[\d(.])/g, "$1*")
    .replace(/÷/g, "/")
    .replace(/(\d) (?=\d{3}\b)/g, "$1");
  t = t.replace(/[a-zA-Zµμ°Ω%]+/g, " ").replace(/\s+/g, "");
  if (!t || !/^[\d.+\-*/^()]+$/.test(t)) return null;
  return t;
}

export function evaluate(expr: string): number | null {
  try {
    const node = math.parse(expr);
    // Only numbers, operators and parentheses are allowed.
    let ok = true;
    node.traverse((n) => { if (!["ConstantNode", "OperatorNode", "ParenthesisNode"].includes(n.type)) ok = false; });
    if (!ok) return null;
    const v = node.evaluate({});
    return typeof v === "number" && Number.isFinite(v) ? v : null;
  } catch { return null; }
}

export function parseStated(s: string): { value: number; sig: number } | null {
  const t = s.replace(/(\d)[ ,](?=\d{3}\b)/g, "$1").replace(/[−–]/g, "-").replace(/\s*[x×]\s*10\s*\^\s*/g, "e");
  const m = t.match(/-?\d+(?:\.\d+)?(?:e-?\d+)?/i);
  if (!m) return null;
  const mant = m[0].split(/e/i)[0]!.replace("-", "");
  const digits = mant.replace(".", "").replace(/^0+/, "");
  const sig = mant.includes(".") ? digits.length : digits.replace(/0+$/, "").length || 1;
  const prefix = t.slice((m.index ?? 0) + m[0].length).match(/^\s*(k|M|G|m|µ|μ)(?=[A-ZΩa-z])/);
  const scale = prefix ? ({ k: 1e3, M: 1e6, G: 1e9, m: 1e-3, µ: 1e-6, μ: 1e-6 } as Record<string, number>)[prefix[1]!]! : 1;
  return { value: Number(m[0]) * scale, sig };
}

const roundSig = (v: number, sig: number) => (v === 0 ? 0 : Number(v.toPrecision(Math.max(1, Math.min(15, sig)))));

export type CalcResult = "pass" | "fail" | "na";
export function calcCheck(substitution: string, statedAnswer: string): CalcResult {
  const expr = normaliseSubstitution(substitution ?? "");
  if (!expr) return "na";
  const computed = evaluate(expr);
  const stated = parseStated(statedAnswer ?? "");
  if (computed == null || !stated) return "na";
  if (Math.abs(computed - stated.value) <= Math.abs(computed) * 0.01) return "pass";
  return Math.abs(roundSig(computed, stated.sig) - stated.value) <= Math.abs(stated.value) * 1e-9 ? "pass" : "fail";
}
