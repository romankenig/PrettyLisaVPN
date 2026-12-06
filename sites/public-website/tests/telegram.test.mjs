import test from "node:test";
import assert from "node:assert/strict";
import { pages, locales, escape } from "../src/pages.mjs";
import { languages, routeFor } from "../src/structure.mjs";

test("localized Telegram invitation sits directly before FAQ only on homepages", () => {
  const all = pages();
  for (const language of languages) {
    const html = all.get(routeFor(language));
    const card = html.match(
      /<aside class="telegram-card wrap"[\s\S]*?<\/aside>/g,
    );
    assert.equal(card?.length, 1);
    assert.match(card[0], /aria-labelledby="telegram-title"/);
    assert.match(card[0], /id="telegram-title"/);
    assert.match(card[0], /href="https:\/\/t\.me\/prettylisavpn"/);
    assert.match(card[0], /aria-hidden="true"/);
    assert.match(
      card[0],
      /<span class="telegram-handle">@prettylisavpn<\/span><a class="button telegram-button"/,
    );
    for (const copy of Object.values(locales[language].telegram)) {
      assert.ok(copy.trim());
      assert.ok(card[0].replaceAll(/<[^>]+>/g, "").includes(escape(copy)));
    }
    assert.match(
      html,
      /class="telegram-card wrap"[\s\S]*?<\/aside>\s*<section class="help section wrap"/,
    );
    assert.doesNotMatch(
      all.get(routeFor(language, "/account/")),
      /telegram-card/,
    );
  }
});
