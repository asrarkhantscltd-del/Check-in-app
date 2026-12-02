// Moved out of routes-legacy.ts, where it was a module-level helper used by both the
// /api/maintenance-status route and the maintenance-mode gate middleware.
export function isMaintenanceMode(): boolean {
  return process.env.MAINTENANCE_MODE === "true";
}
