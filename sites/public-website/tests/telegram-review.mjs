import assert from "node:assert/strict";

export async function reviewTelegram(page, output, language, width) {
  const card = page.locator(".telegram-card");
  await card.scrollIntoViewIfNeeded();
  const link = card.getByRole("link");
  assert.equal(await link.getAttribute("href"), "https://t.me/prettylisavpn");
  const bounds = await card.boundingBox();
  const button = await link.boundingBox();
  const handle = card.locator(".telegram-handle");
  assert.equal(await handle.innerText(), "@prettylisavpn");
  assert.equal(await handle.isVisible(), true);
  const nickname = await handle.boundingBox();
  assert.ok(nickname.x >= bounds.x);
  assert.ok(nickname.x + nickname.width <= bounds.x + bounds.width);
  if (width > 1000) {
    assert.ok(nickname.x + nickname.width <= button.x);
    assert.ok(nickname.y < button.y + button.height);
    assert.ok(nickname.y + nickname.height > button.y);
  } else {
    assert.ok(nickname.y + nickname.height <= button.y);
  }
  const faq = await page.locator("#help").boundingBox();
  assert.ok(
    bounds.width > 0 && bounds.x >= 0 && bounds.x + bounds.width <= width,
  );
  assert.ok(button.height >= 44 && button.x >= bounds.x);
  assert.ok(button.x + button.width <= bounds.x + bounds.width + 1);
  assert.ok(bounds.y + bounds.height <= faq.y);
  await link.focus();
  assert.equal(
    await link.evaluate((node) => node === document.activeElement),
    true,
  );
  assert.notEqual(
    await link.evaluate((node) => getComputedStyle(node).outlineStyle),
    "none",
  );
  if (!language && [390, 1280].includes(width)) {
    await card.screenshot({ path: `${output}/00-telegram-${width}.png` });
  }
}
