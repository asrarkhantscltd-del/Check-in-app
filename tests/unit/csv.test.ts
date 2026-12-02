// Migrated from tests/admin-fixes.test.ts (node:test) to Vitest — logic unchanged.
import { describe, it, expect } from "vitest";
import { toCsv } from "../../server/csv";

describe("CSV export", () => {
  const cols = [
    { header: "a", value: (r: any) => r.a },
    { header: "b", value: (r: any) => r.b },
  ];

  it("quotes and commas survive a round trip", () => {
    const csv = toCsv([{ a: 'say "hi"', b: "one, two" }], cols);
    expect(csv.includes('"say ""hi"""')).toBe(true);
    expect(csv.includes('"one, two"')).toBe(true);
  });

  it("neutralises spreadsheet formula injection", () => {
    // A check-in note is free text written by a user. Without this, a note
    // starting with "=" executes when the export is opened in Excel.
    for (const dangerous of ["=SUM(A1:A9)", "+1", "-1", "@import"]) {
      const csv = toCsv([{ a: dangerous, b: "" }], cols);
      expect(csv.includes(`'${dangerous}`)).toBe(true);
    }
  });

  it("leaves ordinary text alone", () => {
    const csv = toCsv([{ a: "Ada Lovelace", b: "GREEN" }], cols);
    expect(csv.includes("Ada Lovelace,GREEN")).toBe(true);
  });

  it("null and undefined become empty cells, not the strings", () => {
    const csv = toCsv([{ a: null, b: undefined }], cols);
    const dataRow = csv.trimEnd().split("\r\n")[1];
    expect(dataRow).toBe(",");
  });

  it("newlines inside a note stay inside one quoted cell", () => {
    const csv = toCsv([{ a: "line one\nline two", b: "x" }], cols);
    expect(csv.includes('"line one\nline two"')).toBe(true);
  });

  it("starts with a BOM so Excel reads non-ASCII names correctly", () => {
    expect(toCsv([{ a: "Zoë", b: "" }], cols).startsWith("﻿")).toBe(true);
  });

  it("an empty result set still carries its header row", () => {
    expect(toCsv([], cols)).toBe("﻿a,b\r\n");
  });
});
