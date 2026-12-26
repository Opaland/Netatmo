// #855 (AGENTS.md §5): what a room or module id read back from this device may look like (raw
// Intuis / Netatmo ids: letters, digits, « _ . : - », 1 to 64 characters). One rule: the state of
// the app (app.ts), the goals (goal.ts) and the lower level (lower.ts) read it here, so widening
// it in one place can no longer drop on reload rooms whose goals stay kept (room-id.test.ts).
/** The characters of such an id, shared with the floor plan (floorplan.ts), which keeps its own shorter bound. */
export const ROOM_ID_CHARS = String.raw`[\w.:-]`;
export const ROOM_ID = new RegExp(`^${ROOM_ID_CHARS}{1,64}$`);
