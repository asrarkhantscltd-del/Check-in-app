// UK mobile number helpers, moved out of storage.ts (where they lived as
// module-level exports alongside the IStorage implementation, unrelated to storage).

export function normalizeMobile(mobile: string): string {
  let normalized = mobile.replace(/[\s\-\(\)]/g, "").trim();

  if (normalized.startsWith("+44")) {
    normalized = "0" + normalized.slice(3);
  } else if (normalized.startsWith("44") && normalized.length > 10) {
    normalized = "0" + normalized.slice(2);
  }

  return normalized;
}

// Convert to E.164 format (+447XXXXXXXXX)
export function toE164(mobile: string): string {
  let normalized = mobile.replace(/[\s\-\(\)]/g, "").trim();

  // Already in E.164 format
  if (normalized.startsWith("+44")) {
    return normalized;
  }

  // UK local format starting with 0
  if (normalized.startsWith("0")) {
    return "+44" + normalized.slice(1);
  }

  // International format without +
  if (normalized.startsWith("44")) {
    return "+" + normalized;
  }

  // Default: assume UK and prepend +44
  return "+44" + normalized;
}
