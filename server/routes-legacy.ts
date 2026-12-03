import type { Express } from "express";
import type { Server } from "http";

// Every endpoint has now moved to server/routes/*. This file is kept as an
// empty shell (rather than deleted outright) until the final cleanup pass
// confirms nothing still imports registerLegacyRoutes or createServer from
// here — see the CCPS-LTD rebuild plan's "Final pass" step.
export async function registerLegacyRoutes(
  httpServer: Server,
  app: Express
): Promise<Server> {
  return httpServer;
}
