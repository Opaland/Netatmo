// #855 (AGENTS.md §5): what a room or module id read back from this device may look like (raw
// Intuis / Netatmo ids: letters, digits, « _ . : - », 1 to 64 characters). One rule: the state of
// the app (app.ts), the goals (goal.ts) and the lower level (lower.ts) read it here, so widening
// it in one place can no longer drop on reload rooms whose goals stay kept (room-id.test.ts).
export const ROOM_ID = /^[\w.:-]{1,64}$/;
