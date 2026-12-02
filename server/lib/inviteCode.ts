// Moved out of DatabaseStorage (was a private method), since both the
// organisations group (server/storage/organisations.ts) and the not-yet-migrated
// communities methods in storage-legacy.ts generate invite codes the same way.
export function generateRandomInviteCode(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  for (let i = 0; i < 8; i++) {
    code += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return code;
}
