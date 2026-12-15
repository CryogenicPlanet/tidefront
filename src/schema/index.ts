// Pure leaf schema/protocol package shared across src/game/, src/multiplayer/,
// worker/, and src/client/. Never imports from simulation, transport, or UI.

export * from "./catalog";
export * from "./orders";
export * from "./room";
