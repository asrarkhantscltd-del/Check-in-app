// CSV serialisation, kept free of database imports so it can be unit-tested on
// its own.

/**
 * Escapes one CSV cell.
 *
 * The leading-apostrophe case matters: a cell starting with =, +, - or @ is
 * treated as a formula by Excel and Google Sheets, so an exported check-in note
 * could execute when the file is opened. Prefixing neutralises that.
 */
function csvCell(value: unknown): string {
  if (value === null || value === undefined) return "";

  let text: string;
  if (value instanceof Date) {
    text = value.toISOString();
  } else if (typeof value === "boolean") {
    text = value ? "true" : "false";
  } else {
    text = String(value);
  }

  if (/^[=+\-@\t\r]/.test(text)) {
    text = `'${text}`;
  }

  if (/[",\n\r]/.test(text)) {
    text = `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export interface CsvColumn<T> {
  header: string;
  value: (row: T) => unknown;
}

export function toCsv<T>(rows: T[], columns: CsvColumn<T>[]): string {
  const lines = [columns.map(c => csvCell(c.header)).join(",")];
  for (const row of rows) {
    lines.push(columns.map(c => csvCell(c.value(row))).join(","));
  }
  // CRLF and a UTF-8 BOM: without the BOM Excel mangles non-ASCII names.
  return "﻿" + lines.join("\r\n") + "\r\n";
}

