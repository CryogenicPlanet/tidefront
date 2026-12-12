if (document.documentElement.classList.contains("lobby-boot"))
  void import("../multiplayer/duel-client");
else void import("./islands").then(({ mountGame }) => mountGame());
