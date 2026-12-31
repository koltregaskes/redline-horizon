import { chromium, devices } from "playwright";

const BASE = process.env.BASE_URL ?? "http://localhost:4517/";
const errors = [];
const browser = await chromium.launch();
const context = await browser.newContext({
  ...devices["iPhone 13"],
  viewport: { width: 390, height: 844 },
});
const page = await context.newPage();
page.on("console", (m) => {
  if (m.type() === "error") errors.push(`console.error: ${m.text()}`);
});
page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));

const fail = (msg) => {
  console.log(`FAIL: ${msg}`);
  process.exitCode = 1;
};
const ok = (msg) => console.log(`ok: ${msg}`);

const scrollX = () =>
  page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);

const driveState = () =>
  page.evaluate(() => ({
    screen: document.querySelector(".app-shell")?.dataset.screen,
    speed: document.querySelector("[data-field='speed']")?.textContent,
    distance: document.querySelector("[data-field='distance']")?.textContent,
    timer: document.querySelector("[data-field='timer']")?.textContent,
  }));

const holdAccelerate = async (ms) => {
  await page.locator("[data-touch='accelerate']").dispatchEvent("pointerdown");
  await page.waitForTimeout(ms);
  await page.locator("[data-touch='accelerate']").dispatchEvent("pointerup");
};

await page.goto(BASE, { waitUntil: "networkidle" });
await page.waitForTimeout(700);

// 1. Portrait: title -> route brief -> launch -> gameplay via touch taps
await page.tap("[data-action='goto-route-brief']");
await page.waitForTimeout(300);
if ((await driveState()).screen !== "route-brief") fail("tap Start drive did not reach route brief");
else ok("tap reached route brief");

await page.tap("[data-action='launch-drive']");
await page.waitForTimeout(5000); // countdown ~3s
let s = await driveState();
if (s.screen !== "drive") fail(`launch did not reach drive screen (screen=${s.screen})`);
else ok(`reached drive screen, timer=${s.timer}`);

// accelerate via touch pad -> real gameplay
await holdAccelerate(2500);
s = await driveState();
const speedNum = parseInt(s.speed ?? "0", 10);
if (speedNum <= 0) fail(`car did not accelerate on touch (speed=${s.speed})`);
else ok(`touch accelerate works, speed=${s.speed}, distance=${s.distance}`);

// 2. Rotate to landscape: touch controls must remain usable
await page.setViewportSize({ width: 844, height: 390 });
await page.waitForTimeout(600);
const land = await page.evaluate(() => {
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
if (land.display === "none" || land.display === "missing") {
  fail(`landscape 844x390: touch controls display=${land.display} — phone player cannot steer`);
} else if (land.hit !== "accelerate") {
  fail(`landscape 844x390: accelerate button covered by ${land.hit}`);
} else {
  ok(`landscape touch controls visible and hittable (display=${land.display})`);
  const before = await driveState();
  await holdAccelerate(2000);
  const after = await driveState();
  if (after.distance === before.distance && after.speed === before.speed) {
    fail(`landscape: accelerate had no effect (speed ${before.speed} -> ${after.speed})`);
  } else {
    ok(`landscape drive still responds: ${before.speed} -> ${after.speed}, ${after.distance}`);
  }
}

// sideways scroll both orientations
await page.setViewportSize({ width: 390, height: 844 });
await page.waitForTimeout(400);
if (await scrollX()) fail("sideways scroll at 390 portrait"); else ok("no sideways scroll portrait");
await page.setViewportSize({ width: 844, height: 390 });
await page.waitForTimeout(400);
if (await scrollX()) fail("sideways scroll at 844 landscape"); else ok("no sideways scroll landscape");

if (errors.length) fail(`console/page errors:\n${errors.join("\n")}`);
else ok("no console errors");

console.log(process.exitCode ? "RESULT: FAIL" : "RESULT: PASS");
await browser.close();
