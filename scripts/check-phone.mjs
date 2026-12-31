import { chromium, devices } from "playwright";

const BASE = process.env.BASE_URL ?? "http://localhost:4173/";

const fail = (msg) => {
  console.log(`FAIL: ${msg}`);
  process.exitCode = 1;
};
const ok = (msg) => console.log(`ok: ${msg}`);

const scrollX = (page) =>
  page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);

const driveState = (page) =>
  page.evaluate(() => ({
    screen: document.querySelector(".app-shell")?.dataset.screen,
    speed: document.querySelector("[data-field='speed']")?.textContent,
    distance: document.querySelector("[data-field='distance']")?.textContent,
    timer: document.querySelector("[data-field='timer']")?.textContent,
  }));

const holdAccelerate = async (page, ms) => {
  await page.locator("[data-touch='accelerate']").dispatchEvent("pointerdown");
  await page.waitForTimeout(ms);
  await page.locator("[data-touch='accelerate']").dispatchEvent("pointerup");
};

const touchControlsState = (page) =>
  page.evaluate(() => {
    const tc = document.querySelector("#touch-controls");
    const display = tc ? getComputedStyle(tc).display : "missing";
    const btn = document.querySelector("[data-touch='accelerate']");
    let hit = null;
    if (btn) {
      const b = btn.getBoundingClientRect();
      const el = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2);
      hit = el?.dataset?.touch ?? el?.tagName ?? null;
    }
    return { display, hit };
  });

async function main() {
  const errors = [];
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({
      ...devices["iPhone 13"],
      viewport: { width: 390, height: 844 },
    });
    const page = await context.newPage();
    page.on("console", (m) => {
      if (m.type() === "error") errors.push(`console.error: ${m.text()}`);
    });
    page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));

    await page.goto(BASE, { waitUntil: "networkidle" });
    await page.waitForTimeout(700);

    // 1. Portrait: title -> route brief -> launch -> gameplay via touch taps
    await page.tap("[data-action='goto-route-brief']");
    await page.waitForTimeout(300);
    if ((await driveState(page)).screen !== "route-brief") fail("tap Start drive did not reach route brief");
    else ok("tap reached route brief");

    await page.tap("[data-action='launch-drive']");
    await page.waitForTimeout(5000); // countdown ~3s
    let s = await driveState(page);
    if (s.screen !== "drive") fail(`launch did not reach drive screen (screen=${s.screen})`);
    else ok(`reached drive screen, timer=${s.timer}`);

    // accelerate via touch pad -> real gameplay
    await holdAccelerate(page, 2500);
    s = await driveState(page);
    const speedNum = parseInt(s.speed ?? "0", 10);
    if (speedNum <= 0) fail(`car did not accelerate on touch (speed=${s.speed})`);
    else ok(`touch accelerate works, speed=${s.speed}, distance=${s.distance}`);

    // 2. Rotate to landscape: touch controls must remain usable
    await page.setViewportSize({ width: 844, height: 390 });
    await page.waitForTimeout(600);
    const land = await touchControlsState(page);
    if (land.display === "none" || land.display === "missing") {
      fail(`landscape 844x390: touch controls display=${land.display} — phone player cannot steer`);
    } else if (land.hit !== "accelerate") {
      fail(`landscape 844x390: accelerate button covered by ${land.hit}`);
    } else {
      ok(`landscape touch controls visible and hittable (display=${land.display})`);
      const before = await driveState(page);
      await holdAccelerate(page, 2000);
      const after = await driveState(page);
      if (after.distance === before.distance && after.speed === before.speed) {
        fail(`landscape: accelerate had no effect (speed ${before.speed} -> ${after.speed})`);
      } else {
        ok(`landscape drive still responds: ${before.speed} -> ${after.speed}, ${after.distance}`);
      }
    }

    // sideways scroll both orientations
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(400);
    if (await scrollX(page)) fail("sideways scroll at 390 portrait"); else ok("no sideways scroll portrait");
    await page.setViewportSize({ width: 844, height: 390 });
    await page.waitForTimeout(400);
    if (await scrollX(page)) fail("sideways scroll at 844 landscape"); else ok("no sideways scroll landscape");

    // 3. Short NON-touch desktop window: touch controls must stay hidden
    const desktop = await browser.newContext({ viewport: { width: 1280, height: 500 } });
    const deskPage = await desktop.newPage();
    await deskPage.goto(`${BASE}?autostart=1&review=1&hold=0`, { waitUntil: "networkidle" });
    await deskPage.waitForTimeout(2500);
    const deskState = await deskPage.evaluate(() => ({
      screen: document.querySelector(".app-shell")?.dataset.screen,
      display: getComputedStyle(document.querySelector("#touch-controls")).display,
      coarse: matchMedia("(pointer: coarse)").matches,
    }));
    await desktop.close();
    if (deskState.screen !== "drive") {
      fail(`desktop probe did not reach drive screen (screen=${deskState.screen})`);
    } else if (deskState.display !== "none") {
      fail(`desktop 1280x500 (pointer:coarse=${deskState.coarse}): touch controls display=${deskState.display} — should stay hidden`);
    } else {
      ok(`desktop 1280x500: touch controls hidden (display=${deskState.display}, pointer:coarse=${deskState.coarse})`);
    }

    if (errors.length) fail(`console/page errors:\n${errors.join("\n")}`);
    else ok("no console errors");
  } finally {
    await browser.close();
  }

  console.log(process.exitCode ? "RESULT: FAIL" : "RESULT: PASS");
}

await main();
