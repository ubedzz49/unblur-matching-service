// Embeddings of "Type — Level" labels mostly key on the level ("Higher Secondary (Class 11-12)"),
// so on their own they call English 11-12 closer to Maths 11-12 than JEE Maths is. Related
// expertise therefore has to be the same subject: the same expertise type, or another type whose
// label names the same subject (e.g. "JEE Main — Maths" and "Mathematics — Higher Secondary").
const SUBJECT_PATTERNS: [string, RegExp][] = [
  ["maths", /\bmaths?\b|\bmathematics\b|\bcalculus\b|\balgebra\b|\bgeometry\b|\btrigonometry\b/],
  ["physics", /\bphysics\b|\bthermodynamics\b|\belectromagnetism\b/],
  ["chemistry", /\bchemistry\b/],
  ["biology", /\bbiology\b|\bbotany\b|\bzoology\b/],
  ["computing", /\bcomputer science\b|\bdata structures\b|\balgorithms\b|\bdsa\b|\bprogramming\b|\bcoding\b/],
  ["english", /\benglish\b/],
  ["economics", /\beconomics\b/],
  ["accounting", /\baccountancy\b|\baccounting\b/],
];

export function subjectsOf(label: string): Set<string> {
  const lower = label.toLowerCase();
  return new Set(SUBJECT_PATTERNS.filter(([, re]) => re.test(lower)).map(([name]) => name));
}

export function sameSubject(
  a: { expertiseTypeId: string; label: string },
  b: { expertiseTypeId: string; label: string },
): boolean {
  if (a.expertiseTypeId === b.expertiseTypeId) return true;
  const sa = subjectsOf(a.label);
  for (const s of subjectsOf(b.label)) if (sa.has(s)) return true;
  return false;
}
