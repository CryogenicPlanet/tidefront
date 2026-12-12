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
  // Opening an invite in a tab already on the menu only changes its hash.
  const reloadLobby = () => location.reload();
  window.addEventListener("hashchange", reloadLobby);
  root.render(
    <Lobby
      code={location.hash.slice(1)}
      failure={failure}
      onStart={(socket, firstState) => {
        window.removeEventListener("hashchange", reloadLobby);
        root.unmount();
        document.body.classList.remove("duel");
        document.body.replaceChildren(game);
        void beginMatch(socket, firstState).catch((error: unknown) => {
          console.error(error);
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
