import { playableKinds, type PlayableKind } from "../game/unit-spec";

// Local-only prototyping registry for borrowed art or audio assets.
// Gameplay rules (economy, legality, combat, targeting, damage) must NEVER use
// placeholders—only visual/audio presentation may temporarily borrow assets
// while a new unit is being prototyped, and CI fails if any public PlayableKind
// ships with an unresolved entry here.
export type AssetPlaceholder = {
  readonly entity: PlayableKind | (string & {});
  readonly surface: "model" | "audio";
  readonly owner: string;
  readonly sourceAsset: string;
  readonly replacement: string;
  readonly scenarioId: string;
};

export const assetPlaceholders: readonly AssetPlaceholder[] = Object.freeze([]);

export function unresolvedPlaceholders(
  entries: readonly AssetPlaceholder[] = assetPlaceholders,
): readonly AssetPlaceholder[] {
  return entries;
}

export function publicPlaceholderViolations(
  entries: readonly AssetPlaceholder[] = assetPlaceholders,
): string[] {
  const shipped = new Set<string>(playableKinds);
  return entries
    .filter((entry) => shipped.has(entry.entity))
    .map(
      (entry) =>
        `${entry.entity} (${entry.surface}): borrowed ${entry.sourceAsset}, needs ${entry.replacement} [owner: ${entry.owner}, scenario: ${entry.scenarioId}]`,
    );
}
