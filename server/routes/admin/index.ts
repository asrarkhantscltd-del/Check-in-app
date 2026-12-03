import express from "express";
import coreRouter from "./core";
import orgsRouter from "./orgs";
import communitiesRouter from "./communities";
import adminsRouter from "./admins";
import settingsRouter from "./settings";
import discountsRouter from "./discounts";
import notificationRulesRouter from "./notificationRules";
import templatesRouter from "./templates";

// Mounts every admin/* sub-router. Relative order among these doesn't matter —
// none of their path patterns overlap (core's /:dataset.csv and
// communities'/:id are on disjoint prefixes) — but kept in the same order the
// monolith registered them in for easy comparison against routes-legacy.ts.
const router = express.Router();

router.use(coreRouter);
router.use(orgsRouter);
router.use(communitiesRouter);
router.use(adminsRouter);
router.use(settingsRouter);
router.use(discountsRouter);
router.use(notificationRulesRouter);
router.use(templatesRouter);

export default router;
