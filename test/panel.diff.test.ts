import { describe, expect, it } from "vitest";
import { wordDiff, type DiffPart } from "../src/panel-logic.js";

const text = (parts: readonly DiffPart[]) => parts.map((part) => (part.kind === "same" ? part.text : part.kind === "added" ? `[+${part.text}]` : `[-${part.text}]`)).join("");

describe("wordDiff: what changed from one value to another, by word", () => {
  it("WD1 equal values are one unchanged part", () => {
    expect(wordDiff("Save all", "Save all")).toEqual([{ kind: "same", text: "Save all" }]);
  });

  it("WD2 an added word is marked added", () => {
    expect(text(wordDiff("Save changes", "Save all changes"))).toBe("Save [+all ]changes");
  });

  it("WD3 a removed word is marked removed", () => {
    expect(text(wordDiff("Save all changes", "Save changes"))).toBe("Save [-all ]changes");
  });

  it("WD4 a replaced word is removed, then added", () => {
    expect(text(wordDiff("Gem i kurven", "Gem i indkøbskurven"))).toBe("Gem i [-kurven][+indkøbskurven]");
  });

  it("WD5 neighbouring parts of one kind are joined", () => {
    expect(wordDiff("a", "a b c")).toEqual([
      { kind: "same", text: "a" },
      { kind: "added", text: " b c" },
    ]);
  });

  it("WD6 from nothing, everything is added; to nothing, everything is removed", () => {
    expect([wordDiff("", "Hej"), wordDiff("Hej", "")]).toEqual([[{ kind: "added", text: "Hej" }], [{ kind: "removed", text: "Hej" }]]);
  });

  it("WD7 two empty values have no parts", () => {
    expect(wordDiff("", "")).toEqual([]);
  });

  it("WD8 line breaks are kept as they are", () => {
    expect(text(wordDiff("a\nb", "a\nc"))).toBe("a\n[-b][+c]");
  });

  it("WD9 joined back, the unchanged and added parts are the new value, and the unchanged and removed the old", () => {
    const parts = wordDiff("Gem alle ændringer i din kurv", "Gem ændringer i kurven nu");
    const join = (keep: DiffPart["kind"]) => parts.filter((part) => part.kind === "same" || part.kind === keep).map((part) => part.text).join("");
    expect([join("removed"), join("added")]).toEqual(["Gem alle ændringer i din kurv", "Gem ændringer i kurven nu"]);
  });

  it("WD10 values too large to compare word by word are shown as one removal and one addition around what they share at the ends", () => {
    const words = Array.from({ length: 2000 }, (_, i) => `w${i}`);
    const from = words.join(" ");
    const to = words.map((word, i) => (i % 2 === 1 ? `x${i}` : word)).join(" ");
    const parts = wordDiff(from, to);
    expect(parts).toEqual([
      { kind: "same", text: "w0 " },
      { kind: "removed", text: from.slice(3) },
      { kind: "added", text: to.slice(3) },
    ]);
  });

  it("WD11 a large value with a small change still shows the change, after what both share at the start and the end", () => {
    const words = Array.from({ length: 5000 }, (_, i) => `w${i}`);
    const from = words.join(" ");
    const to = words.map((word, i) => (i === 2500 ? "changed" : word)).join(" ");
    expect(text(wordDiff(from, to))).toBe(from.replace(" w2500 ", " [-w2500][+changed] "));
  });
});
