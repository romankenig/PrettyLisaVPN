import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { portalCopy } from "../src/portal-copy.mjs";

// Distinct mock receipts/URLs make stale navigation observable. No live provider.
export async function reviewFreshCheckout(browser, origin) {
  const context = await browser.newContext({ locale: "ru-RU" });
  const page = await context.newPage();
  const t = portalCopy.ru, account = randomUUID(), offer = randomUUID();
  const records = new Map(), requests = new Map(), commands = [], visits = [];
  let commerce = null, nativeCard = null;
  let current = null, lost = false, renewal = false, rejectRequest = null;
  const create = () => {
    const id = randomUUID();
    const result = { id, status: "PENDING", redirect_url: `https://checkout.provider.example/pay/${id}` };
    records.set(id, result);
    return result;
  };
  const billing = () => ({
    revision: "revision", provider_mode: "LIVE", payment_operations_available: true,
    plan: "PREMIUM", status: "ACTIVE", auto_renew: false,
    paid_until: "2030-12-06T10:35:00Z", current_price: { amount_minor: 39900, currency: "RUB" },
    new_contract_required: false, pending_operation_id: current?.id ?? null,
    replacement_action: current ? "RENEW" : null, actions: current ? [] : ["RENEW"],
    payment_routes: [{ id: "SBP", currencies: ["RUB"], recurring_currencies: [] }],
    offers: [{ id: offer, prices: { RUB: { amount_minor: 39900 } } }],
  });
  await page.route("https://checkout.provider.example/**", route => {
    visits.push(route.request().url());
    return route.fulfill({ contentType: "text/html", body: "Mock payment" });
  });
  await page.route("**/api/web/billing/**", async route => {
    const path = new URL(route.request().url()).pathname.split("/api/web/billing")[1];
    const reply = json => route.fulfill({ json });
    if (path === "/offers") {
      const body = route.request().postDataJSON();
      return reply(body.code === "YEAR" ? { ...commerce, packages: [{package:0,months:12,price:238800,total:191000,code:"YEAR"}] } : commerce);
    }
    if (path === "/overview") return reply({ commerce, account_id: account, email: "fixture@example.test",
      checkout_context: { language: "ru", initial_country: "RU" }, billing: billing() });
    if (path === "/exchange") return reply({ status: "authenticated", checkout_context:
      nativeCard ? { language: "ru", initial_country: "RU", card: nativeCard } : null });
    if (path.startsWith("/operations/")) return reply(records.get(path.split("/").at(-1)));
    if (path === "/renewals/resolve") return reply({
      amount_minor: 39900, currency: "RUB", paid_until: "2030-12-06T10:35:00Z",
      available: true, operation: current ? { ...current, redirect_url: null } : null,
    });
    if (path === "/operations" || path === "/renewals/pay") {
      const command = route.request().postDataJSON();
      commands.push(command);
      if (command.request_id === rejectRequest)
        return route.fulfill({ status: 409, json: { error: { code: "BILLING_REVISION_CHANGED" } } });
      let result = requests.get(command.request_id);
      if (!result) {
        if (current && !renewal) assert.equal(command.replace_operation_id, current.id);
        if (current) current.redirect_url = null;
        result = current = create();
        requests.set(command.request_id, result);
      }
      if (lost) { lost = false; return route.abort("failed"); }
      return reply(result);
    }
    return route.fulfill({ status: 404, json: {} });
  });
  try {
    current = create();
    const oldURL = current.redirect_url;
    await page.goto(origin + "/account/");
    await page.getByRole("button", { name: t.renew, exact: true }).waitFor();
    await page.reload();
    await page.getByRole("button", { name: t.renew, exact: true }).click();
    await page.waitForURL("https://checkout.provider.example/**");
    assert.notEqual(page.url(), oldURL);
    assert.equal(commands.length, 1);
    assert.equal(visits.length, 1);
    const first = current;
    await page.goto(origin + "/account/#action=pay&client=android");
    await page.waitForURL("https://checkout.provider.example/**");
    assert.notEqual(current.id, first.id);
    assert.equal(commands.at(-1).replace_operation_id, first.id);
    assert.equal(visits.includes(oldURL), false);

    // A lost response is recovered under the SAME UUID before a fresh click
    // creates its replacement; the recovered old URL must never be visited.
    await page.goto(origin + "/account/");
    lost = true;
    await page.getByRole("button", { name: t.renew, exact: true }).click();
    await page.getByRole("heading", { name: t.failure, exact: true }).waitFor();
    const uncertain = current, uncertainCommand = commands.at(-1);
    const before = commands.length;
    await page.goto(origin + "/account/#action=pay&client=android");
    await page.waitForURL("https://checkout.provider.example/**");
    assert.deepEqual(commands[before], uncertainCommand);
    assert.equal(commands.length, before + 2);
    assert.equal(commands.at(-1).replace_operation_id, uncertain.id);
    assert.notEqual(commands.at(-1).request_id, uncertainCommand.request_id);
    assert.equal(visits.some(url => url.endsWith(uncertain.id)), false);

    await page.goto(origin + `/account/success/?operation=${current.id}`);
    await page.getByRole("button", { name: t.check, exact: true }).click();
    assert.equal(commands.length, before + 2);
    assert.equal(await page.locator('a[href^="https://checkout.provider.example"]').count(), 0);

    // A definitively rejected old request does not trap a fresh native action.
    rejectRequest = randomUUID();
    await page.evaluate(({ account, request_id }) => {
      localStorage.setItem("prettylisa.billing." + account, JSON.stringify({ command: {
        request_id, action: "RENEW", expected_revision: "stale",
      } }));
    }, { account, request_id: rejectRequest });
    const beforeRejected = commands.length;
    await page.goto(origin + "/account/#action=pay&client=android");
    await page.waitForURL("https://checkout.provider.example/**");
    assert.equal(commands[beforeRejected].request_id, rejectRequest);
    assert.equal(commands.length, beforeRejected + 2);
    assert.notEqual(commands.at(-1).request_id, rejectRequest);

    // Reminder GET/refresh never resumes an old checkout. Each explicit Pay
    // submits a new request, while a lost POST still recovers its durable UUID.
    renewal = true;
    const token = "r".repeat(43), beforeRenewal = commands.length;
    await page.goto(origin + `/account/#renewal=${token}`);
    await page.getByRole("button", { name: t.pay, exact: true }).waitFor();
    await page.reload();
    await page.getByRole("button", { name: t.pay, exact: true }).click();
    await page.waitForURL("https://checkout.provider.example/**");
    const renewed = current;
    assert.equal(commands.length, beforeRenewal + 1);
    await page.goto(origin + `/account/#renewal=${token}`);
    lost = true;
    await page.getByRole("button", { name: t.pay, exact: true }).click();
    await page.getByRole("alert").waitFor();
    const lostRenewal = current, lostRequest = commands.at(-1);
    await page.reload();
    await page.getByRole("button", { name: t.pay, exact: true }).click();
    await page.waitForURL("https://checkout.provider.example/**");
    assert.deepEqual(commands.at(-2), lostRequest);
    assert.notEqual(commands.at(-1).request_id, lostRequest.request_id);
    assert.notEqual(current.id, renewed.id);
    assert.equal(visits.some(url => url.endsWith(lostRenewal.id)), false);
    commerce = {campaign:randomUUID(),manual:false,routes:["SBP"],packages:[1,3,12].map((term,i)=>({
      term,months:term,package:i,code:"",price:[39900,99900,349900][i],total:[39900,99900,349900][i],
      original_amount_minor:49900*term,monthly_minor:[39900,33300,29200][i],
      usd_preview:{amount_minor:[499,1199,4399][i],original_amount_minor:700*term,monthly_minor:[500,400,370][i]},
    }))};
    renewal = false;
    nativeCard = commerce.campaign.replaceAll("-", "") + ".1.99900.RUB";
    for (const client of ["android", "chrome"]) {
      const previous = current.id, count = commands.length;
      await page.goto(origin + "/account/#handoff=" + client[0].repeat(43) + "&client=" + client);
      await page.waitForURL("https://checkout.provider.example/**");
      assert.equal(commands.length, count + 1);
      assert.equal(commands.at(-1).replace_operation_id, previous);
      assert.equal(commands.at(-1).selection.package, 1);
      assert.notEqual(current.id, previous);
      assert.equal(page.url(), current.redirect_url);
    }
    nativeCard = null;
    const packageCount = commands.length;
    await page.goto(origin+"/account/");
    const rows = page.locator(".package-rows label");
    await rows.first().waitFor();
    assert.equal(await page.locator(".portal-plan > :first-child").getAttribute("data-purchase-offer"), "");
    assert.match(await rows.first().innerText(),/292/);
    assert.match(await rows.first().innerText(),/в месяц/);
    assert.equal(await page.locator(".portal-purchase .portal-price-note:visible").count(),0);
    await page.locator(".portal-purchase").screenshot({path:"review/billing/packages-rub.png"});
    await rows.nth(1).click();
    await page.locator(".package-currency button").last().click();
    assert.match(await rows.first().locator("b").innerText(),/3,7\s*\$/);
    assert.match(await rows.first().innerText(),/43,99\s*\$/);
    assert.equal(await page.locator(".portal-purchase button.button:visible").count(),0);
    await page.locator(".portal-purchase").screenshot({path:"review/billing/packages-usd.png"});
    await page.locator(".package-currency button").first().click();
    assert.match(await page.locator(".portal-purchase button.button").innerText(),/999/);
    assert.equal(commands.length,packageCount);
    commerce = { campaign:randomUUID(), manual:true, routes:["SBP"], packages:[{package:0,months:12,price:238800,total:238800,code:""}] };
    const count = commands.length;
    await page.goto(origin + "/account/#action=pay&client=android");
    await page.getByPlaceholder("Промокод").fill("year");
    assert.equal(commands.length,count);
    await page.getByRole("button",{name:"Применить"}).click();
    await page.locator(".portal-packages del").waitFor();
    await page.locator(".portal-purchase button.button").click();
    await page.waitForURL("https://checkout.provider.example/**");
    assert.deepEqual(commands.at(-1).selection,{campaign:commerce.campaign,package:0,months:12,total:191000,code:"YEAR"});
    console.log("Fresh checkout: website, Android entry, reminders, lost responses and status-only returns passed.");
  } finally { await context.close(); }
}
