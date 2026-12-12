// Private-match landing page. duel-client.ts fills #inviteBox (Host / Join /
// Copy invite buttons) and #notice; this only renders the chart around them.

const chart = `<svg class="lobby-chart" viewBox="0 0 320 120" aria-hidden="true" focusable="false">
  <path class="coast" d="M14 96c10-14 30-12 36-26s22-16 30-6 4 26-12 32-40 14-54 0Z"/>
  <path class="coast" d="M248 30c12-12 34-8 42 4s2 28-14 30-30-4-34-14 0-14 6-20Z"/>
  <path class="coast islet" d="M150 76c6-6 16-4 18 2s-4 12-12 11-10-7-6-13Z"/>
  <path class="route" d="M58 74C110 34 180 104 262 46"/>
  <g class="port blue"><circle cx="58" cy="74" r="7"/><text x="58" y="78">★</text></g>
  <g class="port red"><circle cx="262" cy="46" r="7"/><text x="262" y="50">★</text></g>
  <g class="rose" transform="translate(290 98)">
    <circle r="15"/><path d="M0-18 3 0 0 18-3 0Z"/><text y="-21">N</text>
  </g>
</svg>`;

export function mountLobby(invited: boolean): void {
  const lede = invited
    ? `<p class="lobby-eyebrow">Sealed orders · Private match</p>
       <h1 id="lobbyTitle">Join <em>Domination</em></h1>
       <p class="lobby-lede">A commander is holding a room for you in <strong>Archipelago Domination</strong>. Join to take the opposing fleet.</p>`
    : `<p class="lobby-eyebrow">Tidefront · Private match</p>
       <h1 id="lobbyTitle">Archipelago <em>Domination</em></h1>
       <p class="lobby-lede">Host a private room, send the link to one rival and plot your turns at the same time.</p>`;

  const steps = invited
    ? ""
    : `<ol class="lobby-steps" aria-label="How private matches work">
         <li><strong>Host</strong> a private room</li>
         <li><strong>Share</strong> the invite link</li>
         <li><strong>Plot</strong> orders together</li>
       </ol>`;

  document.body.innerHTML = `<main id="lobby" class="${invited ? "is-invited" : "is-home"}" aria-labelledby="lobbyTitle">
  ${chart}
  <div class="lobby-head">${lede}</div>
  ${steps}
  <section class="lobby-play" aria-label="${invited ? "Join match" : "Private match"}">
    <div id="inviteBox"></div>
    <p id="notice" role="status" aria-live="polite"></p>
  </section>
  <dl class="lobby-rules">
    <div><dt>Score</dt><dd>Supply 2 ★ ports for +2 VP a turn, 3 for +5</dd></div>
    <div><dt>Win</dt><dd>Reach 100 VP or hold the enemy capital ♛ for 3 turns</dd></div>
  </dl>
  <p class="lobby-warn"><span aria-hidden="true">⚓</span> Keep this tab open. Closing or refreshing it ends the match.</p>
  <div class="lobby-solo">
    <span>${invited ? "Not now?" : "No rival yet?"}</span>
    <a href="?mission=domination">Play solo vs AI →</a>
  </div>
</main>`;
}
