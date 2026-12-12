import { chromium } from "playwright";
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const p = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  p.on("pageerror", (e) => console.log(e.message));
  p.on("console", (m) => console.log(m.text().slice(0, 120)));
  const url = "http://localhost:4173";
  await p.goto(url);
  await p.waitForTimeout(700);
  await p.screenshot({ path: "/tmp/tidemenu.jpg" });
  await p.click("#solo", { timeout: 3000 });
  await p.waitForSelector("header", { timeout: 4000 });
  await p.click("#tank");
  await p.locator(".tag").nth(2).click({ button: "right" });
  await p.waitForTimeout(450);
  await p.screenshot({ path: "/tmp/tidegame.jpg" });
  await p.keyboard.press("Space");
  await p.keyboard.down("d");
  await p.waitForTimeout(900);
  await p.keyboard.up("d");
  await p.screenshot({ path: "/tmp/tideclose.jpg" });
  console.log(
    "fps",
    await p.evaluate(async () => {
      const start = performance.now();
      for (let i = 0; i < 30; i++) await new Promise(requestAnimationFrame);
      return 30000 / (performance.now() - start);
    }),
  );
  await p.goto(url);
  await p.click("#host");
  await p.waitForSelector("#invite button", { timeout: 3000 });
  const link = (await p.locator("#invite").innerText()).match(/http.*/)![0];
  const q = await browser.newPage();
  await q.goto(link);
  for (const page of [p, q]) {
    await page.waitForSelector("header", { timeout: 5000 });
    console.log(await page.locator("main").innerText());
  }
  await q.close();
  await p.getByText("Opponent left").waitFor({ timeout: 2500 });
} finally {
  await browser.close();
}
