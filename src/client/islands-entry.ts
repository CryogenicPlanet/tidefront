const search = new URLSearchParams(location.search);
if (search.get("mission") === "domination" && search.has("duel"))
  void import("../multiplayer/duel-client");
else void import("./islands").then(({ mountGame }) => mountGame());
