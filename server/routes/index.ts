import type { Express } from "express";
import type { Server } from "http";
import { registerLegacyRoutes } from "../routes-legacy";
import { maintenanceGate } from "../middleware/maintenanceGate";
import { userExistsGate } from "../middleware/userExistsGate";
import { retiredBillingGate } from "../middleware/retiredBilling";
import { systemPreGateRouter, systemPostGateRouter } from "./system";
import remindersRouter from "./reminders";
import authRouter from "./auth";
import familyRouter from "./family";
import orgRouter from "./org";
import billingRouter from "./billing";
import communitiesRouter from "./communities";
import checkinsRouter from "./checkins";
import connectionsRouter from "./connections";
import alertSubscriptionsRouter from "./alertSubscriptions";
import invitesRouter from "./invites";
import usersRouter from "./users";
import notificationsRouter from "./notifications";
import adminRouter from "./admin/index";

// Mounts every migrated per-feature router, in the same relative order the monolith
// registered them in, then falls through to routes-legacy.ts's registerLegacyRoutes()
// for everything not yet split out. As each feature area migrates, its router gets
// added here and its endpoints get cut out of routes-legacy.ts — see the CCPS-LTD
// rebuild plan for the full area-by-area order.
//
// Registration order matters: the three gates below are global /api middleware that
// must run before any route they're meant to protect. /api/maintenance-status was
// originally registered BEFORE these gates (so a deleted-user token still gets a plain
// reply from it) and /api/health AFTER them — preserved exactly here, not folded into
// one combined mount point. See server/routes/system.ts for why.
export async function registerRoutes(httpServer: Server, app: Express): Promise<Server> {
  app.use(systemPreGateRouter);

  app.use("/api", maintenanceGate);
  app.use("/api", userExistsGate);
  app.use("/api", retiredBillingGate);

  app.use(systemPostGateRouter);
  app.use(authRouter);
  app.use(checkinsRouter);
  app.use(connectionsRouter);
  app.use(alertSubscriptionsRouter);
  app.use(communitiesRouter);
  app.use(invitesRouter);
  app.use(usersRouter);
  app.use(billingRouter);
  app.use(remindersRouter);
  app.use(familyRouter);
  app.use(orgRouter);
  app.use(notificationsRouter);
  app.use(adminRouter);

  return registerLegacyRoutes(httpServer, app);
}
