// Phone flight deck: one tap from a carrier or airfield's peek sheet to its
// planes, controls before notes, the map kept clear while a plane picks a
// target, a clear way back, and a fresh sheet for every new selection.
// Drives real touch input (Playwright taps and CDP touch drags).
//   bun tests/browser/planes.smoke.ts [origin]
// TIDEFRONT_SHOTS=<dir> saves a screenshot of each step.
import assert from "node:assert/strict";
import { chromium, devices, type Page } from "playwright";

const origin = process.argv[2] ?? "https://tidefront.localhost";
const shots = process.env.TIDEFRONT_SHOTS;
const browser = await chromium.launch({ channel: "chrome" });

const sheet = (p: Page) => p.locator("#unitWindow");
const state = (p: Page) =>
  sheet(p).evaluate((s) => ({ detent: s.dataset.sheet, view: s.dataset.view }));

async function settled(p: Page) {
  await sheet(p).evaluate(async (s) => {
    await Promise.all(s.getAnimations().map((a) => a.finished.catch(() => {})));
  });
  await p.waitForTimeout(80);
}

/** A finger drag inside the sheet's scrolling body. */
async function swipeBody(p: Page, dy: number) {
  const box = await p.locator("#unitWindow .sheetBody").boundingBox();
  assert(box, "sheet body missing");
  const session = await p.context().newCDPSession(p);
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  const at = (o: number) => [{ id: 0, x, y: y + o }];
  await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: at(0) });
  for (let i = 1; i <= 10; i++)
    await session.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: at((dy * i) / 10) });
  await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await session.detach();
  await p.waitForTimeout(250);
}

/** Header buttons never cover the scrolling list, at any scroll position. */
async function headerClear(p: Page) {
  const overlap = await p.evaluate(() => {
    const body = document.querySelector("#unitWindow .sheetBody")!.getBoundingClientRect();
    return ["#sheetExpand", "#sheetDismiss", "#sheetBack"]
      .map((q) => document.querySelector<HTMLElement>(q))
      .filter((b): b is HTMLElement => !!b && !b.hidden && b.offsetWidth > 0)
      .map((b) => ({ id: b.id, bottom: b.getBoundingClientRect().bottom }))
      .filter((b) => b.bottom > body.top + 1);
  });
  assert.deepEqual(overlap, [], "header controls float over the list");
}

async function shot(p: Page, name: string) {
  if (shots) await p.screenshot({ path: `${shots}/${name}.png` });
}

async function checkDeck(p: Page, tag: string, height: number, port = false) {
  // Peek: Planes leads a unit's rail (a port's sits under its build list),
  // fully on screen, no sideways scroll needed.
  await settled(p);
  assert.equal((await state(p)).detent, "peek");
  const planes = p.locator("#planesButton");
  await planes.waitFor();
  const rail = await p.evaluate(() => {
    const bar = document.querySelector("#actionBar")!;
    const first = [...bar.querySelectorAll<HTMLElement>("button")]
      .filter((b) => b.offsetWidth)
      .sort((a, b) => a.getBoundingClientRect().x - b.getBoundingClientRect().x)[0];
    const box = document.querySelector("#planesButton")!.getBoundingClientRect();
    return { first: first?.id, left: box.left, right: box.right, width: innerWidth, scroll: bar.scrollLeft };
  });
  if (!port) assert.equal(rail.first, "planesButton", "Planes is not the first quick order");
  assert(rail.left >= 0 && rail.right <= rail.width + 1 && rail.scroll === 0, "Planes off screen");
  await shot(p, tag + "-peek");

  // One tap: the full sheet on the deck alone, scrolled to the top.
  await planes.tap();
  await settled(p);
  assert.deepEqual(await state(p), { detent: "full", view: "planes" });
  assert(await p.locator("#actionBar").isHidden(), "orders still shown under the deck");
  assert(await p.locator("#sheetBack").isVisible(), "no way back");
  assert.equal(await p.locator("#unitWindow .sheetBody").evaluate((b) => b.scrollTop), 0);
  const order = await p.locator("#hangar").evaluate((deck) => {
    const kids = [...deck.children] as HTMLElement[];
    const controls = kids.filter((k) => k.matches(".planeRow, .strikeRow, button"));
    const notes = kids.filter((k) => k.matches(".baseNote:not(.transferNote, .flightStatus, .baseState)"));
    const lastControl = Math.max(-1, ...controls.map((k) => kids.indexOf(k)));
    const firstPlane = deck.querySelector(".planeRow, .strikeRow");
    const body = document.querySelector("#unitWindow .sheetBody")!.getBoundingClientRect();
    const legend = document.querySelector("#rangeLegend");
    return {
      controls: controls.length,
      notesBeforeControls: notes.filter((n) => kids.indexOf(n) < lastControl).map((n) => n.textContent),
      firstPlaneVisible: !!firstPlane && firstPlane.getBoundingClientRect().bottom <= body.bottom + 1,
      legendAfter: !legend || !!(deck.compareDocumentPosition(legend) & Node.DOCUMENT_POSITION_FOLLOWING),
      legendOpen: legend instanceof HTMLDetailsElement && legend.open,
    };
  });
  assert(order.controls > 0, "deck has no controls");
  assert.deepEqual(order.notesBeforeControls, [], "notes sit above the plane controls");
  assert(order.firstPlaneVisible, "first plane control below the fold");
  assert(order.legendAfter && !order.legendOpen, "range legend not secondary");
  await headerClear(p);
  // Plane buttons are full touch targets.
  const small = await p.locator("#hangar button:visible").evaluateAll((bs) =>
    bs.filter((b) => b.getBoundingClientRect().height < 43).map((b) => b.textContent),
  );
  assert.deepEqual(small, [], "small deck buttons");
  // Nothing in the deck runs off the side.
  assert(
    await p.locator("#hangar").evaluate((d) =>
      [...d.querySelectorAll<HTMLElement>("*")].every((n) => n.getBoundingClientRect().right <= innerWidth + 1),
    ),
    "deck overflows the screen",
  );
  await shot(p, tag + "-planes");
  // Scroll the list with a finger; the header still never covers it.
  await swipeBody(p, -Math.min(260, height * 0.4));
  await headerClear(p);
  await shot(p, tag + "-planes-scrolled");
  await swipeBody(p, Math.min(260, height * 0.4));

  // Transfer opens its destinations right under that plane.
  const transfer = p.locator("#hangar .planeRow button.transfer:enabled").first();
  if (await transfer.count()) {
    await transfer.tap();
    const next = await p.evaluate(() => {
      const open = document.querySelector('#hangar button.transfer[aria-expanded="true"]');
      const row = open?.closest(".planeRow");
      const after = row?.nextElementSibling;
      return after?.className ?? "";
    });
    assert.match(next, /transferNote/, "destinations not under the plane");
    await shot(p, tag + "-transfer");
    await p.locator('#hangar button.transfer[aria-expanded="true"]').tap();
    assert.equal(await p.locator("#hangar .dest").count(), 0);
  }

  // Scout or Patrol: the sheet drops to peek so the board shows, then the
  // deck comes back once the pick is cancelled.
  const pick = p.locator("#hangar .planeRow button", { hasText: /^(Scout|Patrol|Move)$/ }).first();
  if (await pick.count()) {
    const word = (await pick.textContent())!.trim();
    await pick.tap();
    await settled(p);
    assert.deepEqual(await state(p), { detent: "peek", view: "orders" }, word + " kept the sheet open");
    const box = await sheet(p).boundingBox();
    assert(box && box.height <= height * 0.4, word + ": sheet hides the map");
    const cancel = p.locator("#actions button", { hasText: /^Cancel (scout|patrol)/ });
    await cancel.waitFor();
    await shot(p, tag + "-" + word.toLowerCase());
    await cancel.tap();
    await settled(p);
    assert.deepEqual(await state(p), { detent: "full", view: "planes" }, "deck not restored after " + word);
  }

  // Strikes: aiming drops to peek too, and Cancel restores the deck.
  const strike = p.locator("#hangar [data-strike]:enabled").first();
  if (await strike.count()) {
    await strike.tap();
    await settled(p);
    assert.deepEqual(await state(p), { detent: "peek", view: "orders" }, "strike kept the sheet open");
    await shot(p, tag + "-strike");
    await p.locator("#actions button", { hasText: "Cancel targeting" }).tap();
    await settled(p);
    assert.deepEqual(await state(p), { detent: "full", view: "planes" }, "deck not restored after strike");
  }

  // Back returns to the orders at the detent the deck opened from.
  await p.locator("#sheetBack").tap();
  await settled(p);
  assert.deepEqual(await state(p), { detent: "peek", view: "orders" });
  assert(await p.locator("#actionBar").isVisible());
  assert(await p.locator("#sheetBack").isHidden());

  // From the full orders sheet, Planes sits in the footer and Back returns there.
  await p.locator("#sheetExpand").tap();
  await settled(p);
  assert.equal((await state(p)).detent, "full");
  assert(await p.locator("#hangar").isHidden(), "deck repeated under the orders");
  await p.locator("#planesButton").tap();
  await settled(p);
  assert.deepEqual(await state(p), { detent: "full", view: "planes" });
  await p.locator("#sheetBack").tap();
  await settled(p);
  assert.deepEqual(await state(p), { detent: "full", view: "orders" });
  await p.locator("#sheetExpand").tap();
  await settled(p);
}

try {
  for (const [device, width, height] of [
    ["iPhone SE", 320, 568],
    ["iPhone 13", 390, 844],
    ["Pixel 7", 844, 390],
  ] as const) {
    const p = await browser.newPage({ ...devices[device], viewport: { width, height } });
    p.setDefaultTimeout(10000);
    const errors: string[] = [];
    p.on("pageerror", (error) => errors.push(error.message));
    const tag = device.replaceAll(" ", "-");
    await p.goto(origin);
    await p.getByText("Play solo", { exact: true }).tap();
    await p.getByRole("button", { name: "Start game" }).tap();
    await p.locator("#briefing:popover-open").waitFor();
    await p.getByText("Start planning", { exact: true }).tap();
    // Phones play with simple controls; the deck must still be one tap away.
    assert.match(p.url(), /guided=1/);

    // Reach the carrier the way a player would: Next until it is up.
    for (let i = 0; i < 12; i++) {
      await p.locator("#go").tap();
      await p.waitForTimeout(150);
      if (/Carrier/.test((await p.locator("#selection").textContent()) ?? "")) break;
    }
    assert.match((await p.locator("#selection").textContent()) ?? "", /Carrier/, "Next never reached the carrier");
    await checkDeck(p, tag + "-carrier", height);

    // A new selection starts on its orders, at peek, at the top.
    await p.locator("#planesButton").tap();
    await settled(p);
    await swipeBody(p, -200);
    await p.locator("#go").tap();
    await settled(p);
    const fresh = await sheet(p).evaluate((s) => ({
      detent: s.dataset.sheet,
      view: s.dataset.view,
      top: s.querySelector(".sheetBody")!.scrollTop,
      rail: s.querySelector("#actionBar")!.scrollLeft,
    }));
    assert.deepEqual(fresh, { detent: "peek", view: "orders", top: 0, rail: 0 }, "new selection kept the old sheet");

    // The home airfield.
    await p.locator("#sheetDismiss").tap();
    for (let i = 0; i < 12 && !(await p.locator(".productionItems").isVisible()); i++) {
      await p.locator("#go").tap();
      await p.waitForTimeout(150);
    }
    await p.locator(".productionItems").waitFor();
    // The home port is a level 2 airfield: its deck is one tap away too.
    assert(await p.locator("#planesButton").isVisible(), "no Planes on the airfield");
    await checkDeck(p, tag + "-airfield", height, true);

    assert.deepEqual(errors, []);
    await p.close();
    console.log("PASS", device, width, height);
  }
  // Tutorial: the AWACS lesson points at a deck button, so the deck opens
  // on its own with that button in view.
  const t = await browser.newPage({ ...devices["iPhone 13"], viewport: { width: 390, height: 844 } });
  t.setDefaultTimeout(10000);
  await t.goto(new URL("/islands.html?mission=domination&tutorial=4", origin).href);
  await t.locator("#training h2", { hasText: "Select the carrier" }).waitFor();
  for (let i = 0; i < 6 && !/Carrier/.test((await t.locator("#selection").textContent()) ?? ""); i++) {
    await t.locator("#go").tap();
    await t.waitForTimeout(200);
  }
  await t.locator("#training h2", { hasText: "Send up your AWACS" }).waitFor();
  await settled(t);
  assert.deepEqual(await state(t), { detent: "full", view: "planes" }, "tutorial deck step left the deck closed");
  assert(await t.locator("#hangar button[data-guide]").isVisible(), "guided deck button hidden");
  await shot(t, "tutorial-awacs");
  await t.locator("#hangar button[data-guide]").tap();
  await settled(t);
  assert.deepEqual(await state(t), { detent: "peek", view: "orders" }, "patrol pick kept the sheet open");
  await t.close();
  console.log("PASS tutorial AWACS");
} finally {
  await browser.close();
}
