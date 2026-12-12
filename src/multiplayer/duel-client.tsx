import { createRoot } from "react-dom/client";
import { Lobby } from "./lobby";
import { beginMatch } from "./session";

function showLobby(failure?: string) {
  const game = document.createDocumentFragment();
  game.append(...Array.from(document.body.childNodes));

  const container = document.createElement("div");
  document.body.classList.add("duel");
  document.body.append(container);
  const root = createRoot(container);
  root.render(
    <Lobby
      code={location.hash.slice(1)}
      failure={failure}
      onStart={(socket, firstState) => {
        root.unmount();
        document.documentElement.classList.remove("lobby-boot");
        document.body.classList.remove("duel");
        document.body.replaceChildren(game);
        void beginMatch(socket, firstState).catch((error: unknown) => {
          console.error(error);
          socket.onclose = null;
          socket.close();
          showLobby(
            "The match could not load. Return to the lobby to try again.",
          );
        });
      }}
    />,
  );
}
showLobby();
