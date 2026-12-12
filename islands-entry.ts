const search = new URLSearchParams(location.search);
if (search.get("mission") === "domination" && search.has("duel"))
  void import("./duel-client");
else void import("./islands");
