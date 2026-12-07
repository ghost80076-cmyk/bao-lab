const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const account = fs.readFileSync(path.join(root, "account.html"), "utf8");
const admin = fs.readFileSync(path.join(root, "admin-wallet.html"), "utf8");
const lights = fs.readFileSync(path.join(root, "lights.html"), "utf8");
const policy = fs.readFileSync(path.join(root, "lights-refund-policy.html"), "utf8");
const accountPricing = account.split(String.fromCharCode(36)).join("");

const packages = [
  { points: 5000, twd: 288, usd: 8 },
  { points: 10000, twd: 576, usd: 16 },
  { points: 20000, twd: 1152, usd: 32 },
  { points: 50000, twd: 2880, usd: 80 }
];

for (const item of packages) {
  const points = item.points.toLocaleString("en-US");
  const twd = item.twd.toLocaleString("en-US");
  assert.ok(
    accountPricing.includes(`NT${twd} → ${points} 燈火`),
    `account TWD package mismatch for ${item.points} points`
  );
  assert.ok(lights.includes(`<b>${points} 燈火</b><span>NT$${twd}</span>`), `public package mismatch for ${item.points} points`);
  assert.ok(policy.includes(`NT$${twd} → ${points} 燈火`), `policy package mismatch for ${item.points} points`);
  assert.equal(
    accountPricing.includes(`NT${twd} / US${item.usd} → ${points} 燈火`),
    false,
    `account must not advertise USD package pricing for ${item.points} points`
  );
  assert.ok(
    admin.includes(`data-pay-twd="${item.twd}" data-pay-usd="${item.usd}" data-points="${item.points}"`),
    `admin package dataset mismatch for ${item.points} points`
  );
  assert.ok(
    admin.includes(`${points} 點<br>NT$${twd} / US$${item.usd}`),
    `admin package label mismatch for ${item.points} points`
  );
}

const base = packages[0];
for (const item of packages.slice(1)) {
  assert.equal(item.twd / item.points, base.twd / base.points, "TWD package pricing must remain linear");
  assert.equal(item.usd / item.points, base.usd / base.points, "USD package pricing must remain linear");
}

for (const stale of ["NT$430 / US$13", "NT$850 / US$26", "NT$2,150 / US$65"]) {
  assert.equal(account.includes(stale), false, `stale player-facing price remains: ${stale}`);
  assert.equal(admin.includes(stale), false, `stale admin price remains: ${stale}`);
}

for (const page of [account, lights, policy]) {
  assert.ok(page.includes("一個月"), "monthly validity must be disclosed");
  assert.ok(page.includes("歸零") && page.includes("不累積至下一期"), "expiry and no rollover must be disclosed");
}
for (const page of [account, lights]) {
  assert.ok(page.includes("NT$168／月") && page.includes("NT$128／月"), "membership prices must be disclosed");
  assert.ok(page.includes("NT$40"), "founder discount must be disclosed");
}
console.log("YoruBay package pricing consistency test passed");
