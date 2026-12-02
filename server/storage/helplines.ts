import { helplines } from "@shared/schema";
import { db } from "../db";
import { eq } from "drizzle-orm";

// Moved out of DatabaseStorage in storage.ts, unchanged logic.
// V1: Helplines (data-driven).
export const helplinesStore = {
  async getHelplines(): Promise<{ id: string; name: string; description: string | null; phone: string; url: string | null; sortOrder: number }[]> {
    const results = await db.select().from(helplines).where(eq(helplines.isActive, true)).orderBy(helplines.sortOrder);
    return results.map(h => ({
      id: h.id,
      name: h.name,
      description: h.description,
      phone: h.phone,
      url: h.url,
      sortOrder: h.sortOrder,
    }));
  },
};
