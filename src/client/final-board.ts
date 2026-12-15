import type { City, State, Team, Unit } from "../game/isles";

const star = (g: State, c: City) =>
  !!c.star || !!g.op?.contest?.objectives.includes(c);
const capital = (g: State, c: City) => !!g.op?.contest?.capitals.includes(c);

export type Inspection = {
  kicker: string;
  title: string;
  detail: string;
  team: Team | -1;
  meter?: number;
};

const side = (team: Team | -1, names: readonly string[]) =>
  team === -1 ? "Neutral" : team === 0 ? names[0] : names[1];

export function inspectUnit(
  u: Unit,
  kind: string,
  names: readonly string[],
): Inspection {
  const hp = Math.max(0, Math.round(u.hp));
  return {
    kicker: side(u.team, names),
    title: kind,
    detail:
      hp +
      " / " +
      u.max +
      " HP" +
      (u.kind === "submarine" ? (u.submerged ? " · Deep" : " · Surfaced") : ""),
    team: u.team,
    ...(u.max ? { meter: Math.max(0, Math.min(1, u.hp / u.max)) } : {}),
  };
}

export function inspectPort(
  g: State,
  c: City,
  names: readonly string[],
): Inspection {
  const tags = [
    capital(g, c) ? "Capital" : "",
    star(g, c) ? "★ Star port" : "",
    "Level " + c.level,
  ].filter(Boolean);
  return {
    kicker: side(c.team, names),
    title: c.name,
    detail: tags.join(" · "),
    team: c.team,
  };
}
