import { describe, expect, it } from "vitest";
import { sameSubject, subjectsOf } from "./subjects.js";

const node = (expertiseTypeId: string, label: string) => ({ expertiseTypeId, label });

describe("subjectsOf", () => {
  it("reads the subject from either part of the label", () => {
    expect([...subjectsOf("JEE Main — Maths")]).toEqual(["maths"]);
    expect([...subjectsOf("Mathematics — Higher Secondary — Science (Class 11-12)")]).toEqual(["maths"]);
    expect([...subjectsOf("Thermodynamics — Higher Secondary (Class 11-12 PCM)")]).toEqual(["physics"]);
    expect([...subjectsOf("Biology — Higher Secondary — PCB (Class 11-12)")]).toEqual(["biology"]);
  });

  it("doesn't read 'Science' in a stream name as computer science", () => {
    expect(subjectsOf("Mathematics — Higher Secondary — Science (Class 11-12)").has("computing")).toBe(false);
  });
});

describe("sameSubject", () => {
  it("keeps levels of the same type", () => {
    expect(sameSubject(node("t-maths", "Mathematics — B.Sc"), node("t-maths", "Mathematics — Primary"))).toBe(true);
  });

  it("links different types that name the same subject", () => {
    expect(sameSubject(node("t-maths", "Mathematics — Higher Secondary"), node("t-jee", "JEE Main — Maths"))).toBe(true);
  });

  it("drops a different subject at the same grade", () => {
    expect(sameSubject(node("t-maths", "Mathematics — Higher Secondary (Class 11-12)"), node("t-eng", "English — Higher Secondary (Class 11-12)"))).toBe(false);
    expect(sameSubject(node("t-maths", "Mathematics — Higher Secondary (Class 11-12)"), node("t-bio", "Biology — Higher Secondary — PCB (Class 11-12)"))).toBe(false);
  });
});
