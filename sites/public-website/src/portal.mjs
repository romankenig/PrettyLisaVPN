import { setHeaderSession } from "./header-session.mjs";
import { portalCopy } from "./portal-copy.mjs";
import {
  cachedPrices,
  browserCheckoutContext,
  checkoutAvailable,
  formatMonthlyPrice,
  purchasePresentation,
} from "./pricing.mjs";

const planEmoji = { DEMO: "⏳", FREE: "🕊️", PREMIUM: "⭐", PLATINUM: "💎" };

// Only use redirect_url from the authenticated billing API, never a URL parameter.
export function providerURL(raw) {
  if (typeof raw !== "string" || raw.length > 2048 || /[\u0000-\u0020\u007f\\]/.test(raw))
    throw new Error("PAYMENT_URL_NOT_ALLOWED");
  const url = new URL(raw);
  if (!/^https:\/\/[^/]/i.test(raw) || url.protocol !== "https:" || !url.hostname ||
      url.port || url.username || url.password || url.hash)
    throw new Error("PAYMENT_URL_NOT_ALLOWED");
  return raw;
}

// Only match a choice returned by the one-time exchange against fresh server prices.
export function matchNativeCard(campaign, id, currency) {
  return campaign?.packages.find(item => !item.recurring && item.total > 0 &&
    id === [campaign.campaign.replaceAll("-", ""), item.package, item.total, currency].join("."));
}

export async function mountPortal(root) {
  const t = portalCopy[document.documentElement.lang] ?? portalCopy.en;
  const api = "/api/web/billing";
  const entryParams = new URLSearchParams(location.hash.slice(1));
  const androidEntry = entryParams.get("client") === "android";
  const chromeEntry = entryParams.get("client") === "chrome";
  const directEntry = entryParams.get("action") === "pay" && (androidEntry || chromeEntry);
  let autoPayClient = null;
  const entryKey = "prettylisa.android-entry";
  const returnKey = "prettylisa.android-return";
  let autoPay = false, androidReturn = androidEntry || /Android/i.test(navigator.userAgent), returnTimer, waitingSince = Date.now();
  try {
    if ((androidEntry || chromeEntry) && !directEntry) sessionStorage.removeItem(entryKey);
    if (chromeEntry) sessionStorage.removeItem(returnKey);
    if (directEntry) sessionStorage.setItem(entryKey, JSON.stringify({ at: Date.now(), client: chromeEntry ? "chrome" : "android" }));
    const entry = JSON.parse(sessionStorage.getItem(entryKey) ?? "null");
    autoPay = !!entry && Date.now() >= entry.at && Date.now() - entry.at < 600000;
    autoPayClient = autoPay ? (entry.client ?? "android") : null;
    androidReturn ||= autoPay && autoPayClient === "android";
    if (!autoPay) sessionStorage.removeItem(entryKey);
  } catch { /* Without recovery storage, do not automatically create a payment. */ }
  let nativeChoice;
  let checkoutContext, campaign, selection, selectedRoute, intervalRoutes=[], contractMonths=1, offerSource = "";
  try { offerSource = sessionStorage.getItem("prettylisa.source") || ""; } catch {}
  const offerLanguage = document.documentElement.lang;
  const offerContext = () => ({source:offerSource,language:offerLanguage});
  const repeatLabel = ({ ru:"Автопродление", en:"Auto-renewal", es:"Renovación automática", fr:"Renouvellement automatique", de:"Automatische Verlängerung", zh:"自动续订" })[offerLanguage] || "Auto-renewal";
  const [promoLabel, applyLabel, invalidLabel, onceLabel] = ({
    ru: ["Промокод", "Применить", "Промокод недоступен", "Разовый платёж без автопродления"],
    en: ["Promo code", "Apply", "Code unavailable", "One-time payment without auto-renewal"],
    de: ["Aktionscode", "Anwenden", "Code nicht verfügbar", "Einmalzahlung ohne automatische Verlängerung"],
    es: ["Código promocional", "Aplicar", "Código no disponible", "Pago único sin renovación automática"],
    fr: ["Code promo", "Appliquer", "Code indisponible", "Paiement unique sans renouvellement automatique"],
    zh: ["优惠码", "使用", "优惠码不可用", "一次性付款，不自动续订"],
  })[document.documentElement.lang] ?? ["Promo code", "Apply", "Code unavailable", "One-time payment without auto-renewal"];
  let account,
    accountEmail,
    overview,
    timer,
    redirectedOperation,
    checkoutOperation,
    generation = 0,
    locked = false;
  let cancelRequested = new URLSearchParams(location.hash.slice(1)).get("action") === "cancel" || new URLSearchParams(location.search).get("action") === "cancel";
  let currency =
    new URLSearchParams(location.search).get("currency") === "USD"
      ? "USD"
      : "RUB";
  const languagePrefix = location.pathname.match(/^\/(en|de|fr|es|zh)\//)?.[1];
  const accountPath =
    (languagePrefix ? "/" + languagePrefix : "") + "/account/";
  const isPaymentUnavailable = () =>
    location.pathname === accountPath + "unavailable/" ||
    (location.pathname === accountPath + "success/" &&
      new URLSearchParams(location.search).get("preview") === "1");
  let returning =
    !isPaymentUnavailable() &&
    [accountPath + "success/", accountPath + "failure/"].includes(
      location.pathname,
    ) || (androidEntry && !directEntry && !cancelRequested);
  const candidate = new URLSearchParams(location.search).get("operation");
  let returnedOperation =
    returning &&
    /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(
      candidate ?? "",
    )
      ? candidate
      : null;
  const pagePath = () =>
    (isPaymentUnavailable() ? accountPath : location.pathname) +
    "?currency=" +
    currency +
    (returnedOperation ? "&operation=" + returnedOperation : "");
  const savedPrices = () => {
    try {
      return cachedPrices(localStorage);
    } catch {
      return null;
    }
  };
  const money = (p) =>
    new Intl.NumberFormat(document.documentElement.lang, {
      style: "currency",
      currency: p.currency,
    }).format(p.amount_minor / 100);
  const date = (raw) =>
    new Intl.DateTimeFormat(document.documentElement.lang, {
      dateStyle: "long",
      timeStyle: "short",
    }).format(new Date(raw));
  const el = (tag, value, className) => {
    const node = document.createElement(tag);
    if (value) node.textContent = value;
    if (className) node.className = className;
    return node;
  };
  const button = (label, action, primary = false) => {
    const node = el("button", label, primary ? "button" : "portal-secondary");
    node.type = "button";
    node.addEventListener("click", () => void guard(action));
    return node;
  };
  const notify = (message) => {
    root.querySelector("[role=alert]")?.remove();
    const node = el("p", message, "portal-error");
    node.role = "alert";
    root.append(node);
  };
  const guard = async (action) => {
    if (locked) return;
    locked = true;
    root.setAttribute("aria-busy", "true");
    try {
      await action();
    } catch (error) {
      if (error.code === "AUTH_INVALID") login();
      else if (androidReturn && error.code !== "otp_invalid" && error.status !== 429)
        checkoutError(t.pendingError);
      else
        notify(
          error.code === "otp_invalid"
            ? t.invalidCode
            : error.status === 429
              ? t.rateLimited
              : t.error,
        );
    } finally {
      locked = false;
      root.removeAttribute("aria-busy");
    }
  };
  async function request(path, body) {
    const response = await fetch(api + path, {
      method: body === undefined ? "GET" : "POST",
      credentials: "same-origin",
      cache: "no-store",
      redirect: "error",
      headers: { "Content-Type": "application/json", "X-PrettyLisa-Web": "1",
        ...(path === "/overview" ? {"X-Offer-Language":checkoutContext?.language ?? offerLanguage, "X-Offer-Source":offerSource,"X-Offer-Currency":checkoutAvailable(checkoutContext)?"RUB":"USD"}:{}) },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(path === "/operations" ? 25000 : 12000),
    });
    const value = await response.json();
    if (!response.ok) {
      const error = new Error("BILLING_REQUEST_FAILED");
      error.code = value.error?.code;
      error.status = response.status;
      throw error;
    }
    return value;
  }
  function screen(title, text) {
    clearTimeout(timer);
    clearTimeout(returnTimer);
    generation++;
    root.replaceChildren(el("h1", title));
    if (text) root.append(el("p", text, "portal-lead"));
    if (account && accountEmail)
      root.append(el("p", accountEmail, "portal-account"));
  }
  function returnToApp(automatic = false) {
    if (!androidReturn) return;
    const testing = location.hostname === "test.prettylisavpn.com";
    const scheme = testing ? "prettylisavpn-test" : "prettylisavpn";
    const app = testing ? "com.prettylisavpn.android.dev" : "com.prettylisavpn.android";
    const target = `intent://billing/return#Intent;scheme=${scheme};package=${app};end`;
    const link = el("a", t.returnAppButton, "button portal-return-app");
    link.href = target;
    link.dataset.returnApp = "";
    root.append(link);
    if (automatic) {
      root.append(el("p", t.returnAppCountdown, "portal-lead"));
      returnTimer = setTimeout(() => { location.assign(target); }, 5000);
    }
  }
  function checkoutError(message, operation = null) {
    checkoutOperation = null;
    screen(t.failure, message);
    history.replaceState(null, "", accountPath + "failure/" + (operation ? "?operation=" + operation.id : ""));
    // A UI timeout does not cancel an uncertain payment or discard its request UUID.
    root.append(button(t.check, () => {
      waitingSince = Date.now();
      return operation ? poll(operation.id) : load();
    }));
    returnToApp(true);
  }
  function availableRoutes(item, currency) {
    return (overview.payment_routes ?? []).filter(route => campaign.routes.includes(route.id)
      && route.currencies.includes(currency)
      && (!item.recurring || (overview.new_contract_required && (route.recurring_currencies?.includes(currency) || intervalRoutes.includes(route.id))))
      && !(route.id === "SBP" && currency === "RUB" && item.total % 100 !== 0));
  }
  function packages(card, p) {
    let preview = false;
    const format = (amount, currency=p.currency) => new Intl.NumberFormat(offerLanguage, {
      style:"currency", currency, currencyDisplay:"narrowSymbol",
      minimumFractionDigits:currency==="RUB" && amount%100===0 ? 0 : 2, maximumFractionDigits:2,
    }).format(amount/100);
    const duration = item => new Intl.NumberFormat(offerLanguage, {style:"unit",unit:item.unit??"month",unitDisplay:"long"}).format(item.months);
    const group = el("fieldset", null, "portal-packages");
    group.append(el("legend", "Premium"));
    const routePicker = el("select"), terms = el("p", "", "portal-price-note");
    const consent = el("label", null, "portal-consent"), check=el("input");
    check.type="checkbox";
    consent.append(check,document.createTextNode(repeatLabel));
    let current;
    const pay=button(t.pay,()=>{
      if (preview || !current || !selectedRoute || (current.recurring && !check.checked)) return;
      if ((campaign.confirm_payment || current.recurring) && !window.confirm((current.recurring?repeatLabel:t.pay)+" · "+format(current.total)+" / "+duration(current))) return;
      if (current.recurring) selection.recurring_months=current.term;
      return startPurchase();
    },true);
    const sync=()=>{pay.disabled=preview || !selectedRoute || (current.recurring && !check.checked);};
    check.addEventListener("change",sync);
    routePicker.addEventListener("change",()=>{selectedRoute=routePicker.value;sync();});
    const choose=item=>{
      current=item;
      selection={campaign:campaign.campaign,package:item.package,months:item.months,total:item.total,code:item.code,...(offerSource?{source:offerSource}:{})};
      const routes=preview ? [] : availableRoutes(item,p.currency);
      routePicker.replaceChildren(...routes.map(route=>new Option(route.id==="SBP" && offerLanguage==="ru"?"СБП":route.id,route.id)));
      selectedRoute=routePicker.value;
      routePicker.hidden=routes.length<2 || item.total===0;
      check.checked=false;
      consent.hidden=!item.recurring;
      consent.style.display=item.recurring?"":"none";
      terms.textContent=!routes.length?t.paymentUnavailableTitle:item.recurring?repeatLabel+" · "+format(item.total)+" / "+duration(item):onceLabel;
      pay.hidden=preview || !routes.length;
      pay.textContent=pay.hidden?"":t.pay+" · "+format(item.total);
      sync();
    };
    const items=[...campaign.packages];
    if (items.every(item=>item.term && !item.recurring)) items.sort((a,b)=>b.term-a.term);
    const preferred=items.find(item=>item.package===campaign.chosen) ?? items.find(item=>item.recommended) ?? items[0];
    const rows = el("div",null,"package-rows");
    function renderRows() {
      rows.replaceChildren();
      for (const item of items) {
        const row=el("label"), radio=el("input");
        radio.type="radio";radio.name="package";radio.checked=item===(current??preferred);
        radio.addEventListener("change",()=>choose(item));
        const details=el("span");
        details.append(el("strong",[item.label,duration(item),item.recurring?repeatLabel:""].filter(Boolean).join(" · ")));
        const price=preview?item.usd_preview:item;
        const show=value=>format(value,preview?"USD":p.currency);
        const total=preview?price.amount_minor:item.total;
        const original=price.original_amount_minor??price.price;
        if(total<original)details.append(el("del",show(original)));
        details.append(document.createTextNode(show(total)));
        row.append(radio,details);
        if(price.monthly_minor){
          const rate=el("b",show(price.monthly_minor));
          rate.append(el("small",offerLanguage==="ru"?"в месяц":t.monthly));
          row.append(rate);
        }
        rows.append(row);
      }
    }
    if(p.currency==="RUB" && items.every(item=>item.usd_preview)){
      const picker=el("div",null,"package-currency");
      for(const unit of ["RUB","USD"]){
        const toggle=el("button",unit);
        toggle.type="button";
        toggle.setAttribute("aria-pressed",String(unit==="RUB"));
        toggle.onclick=()=>{
          preview=unit==="USD";
          for(const other of picker.children)other.setAttribute("aria-pressed",String(other===toggle));
          renderRows();
          choose(current);
        };
        picker.append(toggle);
      }
      group.append(picker);
    }
    renderRows();
    group.append(rows);
    choose(preferred);
    card.append(group);
    if(campaign.manual){
      const input=el("input");
      input.placeholder=promoLabel;input.setAttribute("aria-label",promoLabel);input.maxLength=32;
      input.value=campaign.applied??selection.code;
      card.append(input,button(applyLabel,async()=>{
        const code=input.value.trim().toUpperCase();
        const next=await request("/offers",{code,currency:p.currency,...offerContext()});
        if(!next)return notify(invalidLabel);
        campaign={...next,applied:code,chosen:next.packages.some(item=>item.package===selection.package && item.code===code)?selection.package:next.packages.find(item=>item.code===code)?.package,revision:campaign.revision};
        summary();
      }));
    }
    card.append(routePicker,terms,consent,pay);
    const seen=campaign.campaign, code=campaign.applied??"";
    const observer=new IntersectionObserver(entries=>{
      if(!entries.some(entry=>entry.isIntersecting))return;
      observer.disconnect();
      void request("/offers",{seen,code,currency:p.currency,...offerContext()}).catch(()=>{});
    });
    observer.observe(group);
    return card;
  }
  function purchaseCard({ signedIn = false, stale = false, compact = false } = {}) {
    const p = purchasePresentation(
      purchaseOverview(),
      currency,
      savedPrices(),
      stale,
      checkoutContext,
    );
    const card = el("section", null, "portal-offer portal-purchase" + (compact ? " portal-purchase-compact" : ""));
    card.dataset.purchaseOffer = "";
    selection = null;
    if (signedIn && campaign && !stale && (campaignPayable(p) ||
      (p.currency==="USD" && !overview.auto_renew && campaign.packages.length &&
       campaign.packages.every(item=>item.monthly_minor && !item.recurring && !availableRoutes(item,"USD").length)))) return packages(card, p);
    if (p.reference) card.dataset.referencePrices = "";
    if (!compact) card.append(
      el(
        "p",
        p.contract ? t.fixedPrice : p.recurring ? t.selected : t.monthAccess,
        "portal-product-label",
      ),
      el("h2", "premium ⭐"),
      el("p", t.productSummary),
    );
    const features = el("ul", null, "portal-benefits");
    for (const feature of [t.unlimited, t.premiumServers, t.devices, t.traffic])
      features.append(el("li", feature));
    if (!compact) card.append(features);
    const row = el("div", null, "portal-price-row"),
      price = el("div");
    const amount = el("p", null, "portal-price");
    if (p.original)
      amount.append(
        el(
          "s",
          formatMonthlyPrice(
            p.original,
            p.currency,
            document.documentElement.lang,
          ),
        ),
      );
    amount.append(
      el(
        "strong",
        formatMonthlyPrice(p.amount, p.currency, document.documentElement.lang),
      ),
    );
    price.append(amount, el("p", t.monthly, "portal-price-period"));
    row.append(price);
    card.append(row);
    if (signedIn) {
      const pay = button(compact ? (p.action === "RENEW" ? t.renew : t.buy) : t.pay, () => startPurchase(), true);
      pay.disabled = true;
      if (p.canPay && !p.recurring) {
        pay.disabled = false;
      } else if (p.canPay) {
        const label = el("label", null, "portal-consent"),
          check = el("input");
        check.type = "checkbox";
        label.append(check, document.createTextNode(t.consent));
        check.addEventListener("change", () => {
          pay.disabled = !check.checked;
        });
        card.append(el("p", t.recurringTerms, "portal-price-note"), label);
      } else {
        const notice = el("p", t.paymentUnavailableTitle, "portal-price-note");
        notice.dataset.paymentUnavailable = "";
        card.append(notice);
      }
      card.append(pay);
    }
    return card;
  }
  function login() {
    account = accountEmail = overview = null;
    setHeaderSession(false);
    screen(t.signIn, t.signInText);
    const form = el("form"),
      emailLabel = el("label", t.email),
      email = el("input");
    email.type = "email";
    email.autocomplete = "email";
    email.required = true;
    email.maxLength = 320;
    emailLabel.append(email);
    form.append(emailLabel);
    const codeLabel = el("label", t.code),
      code = el("input");
    code.type = "text";
    code.inputMode = "numeric";
    code.autocomplete = "one-time-code";
    code.pattern = "[0-9]{6}";
    code.maxLength = 6;
    codeLabel.append(code);
    codeLabel.hidden = true;
    form.append(codeLabel);
    const submit = el("button", t.sendCode, "button");
    submit.type = "submit";
    form.append(submit);
    let sent = false;
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      void guard(async () => {
        if (!sent) {
          await request("/request-otp", { email: email.value });
          sent = true;
          email.readOnly = true;
          code.required = true;
          codeLabel.hidden = false;
          submit.textContent = t.signIn;
          code.focus();
          form.append(
            el("p", t.codeSent),
            button(t.otherEmail, () => login()),
          );
        } else {
          await request("/login", { email: email.value, code: code.value });
          code.value = "";
          await load();
        }
      });
    });
    const layout = el("div", null, "portal-login-layout");
    layout.append(purchaseCard(), form);
    root.append(layout);
  }
  const journalKey = () => "prettylisa.billing." + account;
  const rejectedPurchase = error => error.status === 409 && [
    "BILLING_OFFER_UNAVAILABLE", "BILLING_REVISION_CHANGED", "BILLING_ACTION_UNAVAILABLE",
    "BILLING_ROUTE_UNAVAILABLE", "BILLING_PRICE_UNSUPPORTED",
    "BILLING_REGION_UNAVAILABLE", "BILLING_REPLACEMENT_UNAVAILABLE",
    "BILLING_OPERATION_IN_PROGRESS",
  ].includes(error.code);
  const purchaseOverview = () => overview?.replacement_action
    ? { ...overview, actions: [overview.replacement_action] } : overview;
  function campaignPayable(p) {
    return !!p.offer?.id && !!overview.revision && overview.provider_mode==="LIVE" && overview.payment_operations_available
      && purchaseOverview().actions?.includes(p.action) && !overview.auto_renew
      && campaign?.packages.some(item=>availableRoutes(item,p.currency).length>0 || item.total%100!==0 && campaign.routes.includes("SBP") && p.currency==="RUB");
  }
  async function startPurchase(journal = null) {
    clearTimeout(timer);
    generation++;
    checkoutOperation = null;
    journal ??= JSON.parse(localStorage.getItem(journalKey()) ?? "null");
    // Recover an uncertain POST using its exact UUID before replacing an unpaid
    // receipt. Never navigate to the recovered checkout on a fresh pay action.
    if (journal?.command && !journal.operation_id) {
      try {
        const recovered = await request("/operations", journal.command);
        localStorage.setItem(journalKey(), JSON.stringify({ operation_id: recovered.id }));
        if (recovered.status === "SUCCEEDED" && journal.command.action !== "CANCEL")
          return watch(recovered);
      } catch (error) {
        if (!rejectedPurchase(error)) throw error;
        localStorage.removeItem(journalKey());
      }
    }
    const value = await request("/overview");
    if (value.account_id !== account) return load();
    overview = value.billing;
    checkoutContext = await browserCheckoutContext();
    const p = purchasePresentation(purchaseOverview(), currency, savedPrices(), false, checkoutContext);
    if (selection) {
      if (!campaignPayable(p) || campaign.revision!==overview.revision || !selectedRoute) return load();
      return begin(p.action,p.offer.id,selectedRoute,overview.pending_operation_id);
    }
    if (!checkoutAvailable(checkoutContext)) return summary();
    if (!p.canPay) return checkoutError(t.paymentUnavailableTitle);
    if (value.commerce && campaignPayable(p)) return load();
    return begin(p.action, p.offer.id, "SBP", overview.pending_operation_id);
  }
  async function load() {
    let value;
    const choice = nativeChoice;
    nativeChoice = null;
    checkoutContext = choice?.context ?? await browserCheckoutContext();
    try {
      value = await request("/overview");
    } catch (error) {
      if (error.code === "AUTH_INVALID") throw error;
      if (androidReturn) return checkoutError(t.error);
      screen(t.title, t.error);
      root.append(
        purchaseCard({ signedIn: true, stale: true }),
        button(t.refresh, load),
      );
      return;
    }
    account = value.account_id;
    setHeaderSession(true, () => guard(logout));
    accountEmail = value.email;
    overview = value.billing;
    try {
      if (androidEntry || (autoPay && autoPayClient === "android")) sessionStorage.setItem(returnKey, account);
      androidReturn = sessionStorage.getItem(returnKey) === account || /Android/i.test(navigator.userAgent);
    } catch { /* Return navigation never controls billing authorization. */ }
    intervalRoutes=value.package_recurring_routes??[];
    contractMonths=value.contract_months??1;
    campaign = value.commerce;
    selection = null;
    if (!choice && campaign?.manual) {
      let linked;
      try {
        linked = JSON.parse(sessionStorage.getItem("prettylisa.promo") ?? "null");
        sessionStorage.removeItem("prettylisa.promo");
      } catch { /* Optional promotion link. */ }
      if (linked && /^[A-Z0-9_-]{3,32}$/.test(linked.code) && Date.now() >= linked.at && Date.now() - linked.at < 3600000) {
        const applied = await request("/offers",{code:linked.code,currency:checkoutAvailable(checkoutContext)?"RUB":"USD",...offerContext()});
        if (applied) campaign = {...applied,applied:linked.code,chosen:applied.packages.find(item=>item.code===linked.code)?.package};
      }
    }
    if (campaign) campaign.revision = overview.revision;
    const shouldStartPayment = autoPay && !campaign;
    autoPay = false;
    sessionStorage.removeItem(entryKey);
    let saved;
    try {
      saved = localStorage.getItem(journalKey());
    } catch {
      /* Reading the account does not require optional browser storage. */
    }
    let journal;
    if (saved) {
      try {
        journal = JSON.parse(saved);
      } catch {
        localStorage.removeItem(journalKey());
      }
      if (journal?.redirected && journal.operation_id)
        redirectedOperation = journal.operation_id;
    }
    if (returnedOperation)
      return watch(
        await request("/operations/" + encodeURIComponent(returnedOperation)),
      );
    if (choice) {
      // Never replace a pending or uncertain payment with a fresh request.
      if (journal?.command && !journal.operation_id) return send(journal.command);
      if (overview.pending_operation_id)
        return watch(await request("/operations/" + encodeURIComponent(overview.pending_operation_id)));
      const p = purchasePresentation(overview, currency, savedPrices(), false, checkoutContext);
      const item = matchNativeCard(campaign, choice.id, p.currency);
      const routes = item ? availableRoutes(item, p.currency) : [];
      const route = routes.find(r => r.id === "SBP") ?? routes[0];
      if (!item || !route || !campaignPayable(p)) return checkoutError(t.paymentUnavailableTitle);
      if (campaign.confirm_payment && !window.confirm(t.pay + " · " +
          money({amount_minor:item.total, currency:p.currency}))) return summary();
      selection = { campaign:campaign.campaign, package:item.package, months:item.months,
        total:item.total, code:item.code };
      return begin(p.action, p.offer.id, route.id);
    }
    if (shouldStartPayment && !checkoutAvailable(checkoutContext)) return summary();
    if (shouldStartPayment) {
      const p = purchasePresentation(purchaseOverview(), currency, savedPrices(), false, checkoutContext);
      if (!p.recurring) return startPurchase(journal);
    }
    // Refreshing an interrupted POST is still the same accepted payment intent.
    if (journal?.command && !journal.operation_id) return send(journal.command);
    const statusOnly = returning || purchasePresentation(overview, currency, null, false, checkoutContext).recurring;
    if (statusOnly && overview.pending_operation_id)
      return watch(
        await request(
          "/operations/" + encodeURIComponent(overview.pending_operation_id),
        ),
      );
    if (journal && typeof journal === "object") {
      if (statusOnly && journal.operation_id && !shouldStartPayment)
        return watch(
          await request(
            "/operations/" + encodeURIComponent(journal.operation_id),
          ),
        );
    }
    if (cancelRequested && overview.actions.includes("CANCEL")) {
      cancelRequested = false;
      return cancel();
    }
    cancelRequested = false;
    if (shouldStartPayment) {
      const purchase = purchasePresentation(overview, currency, savedPrices(), false, checkoutContext);
      // Existing recurring contracts still require their explicit consent screen.
      if (purchase.canPay && !purchase.recurring) return begin(purchase.action, purchase.offer.id, "SBP");
      if (!purchase.recurring) return checkoutError(t.paymentUnavailableTitle);
    }
    summary();
  }
  function summary() {
    const planLabel =
      `${overview.plan.toLowerCase()} ${planEmoji[overview.plan] ?? ""}`.trim();
    const showPurchase =
      !checkoutAvailable(checkoutContext) ||
      overview.new_contract_required ||
      overview.plan !== "PREMIUM" ||
      overview.replacement_action ||
      overview.actions.includes("RENEW");
    screen(t.title, showPurchase ? null : t.fixedPrice);
    const card = el("section", null, "portal-plan");
    card.append(el("p", t.yourPlan), el("span", planLabel, "portal-badge"));
    if (overview.current_price && !showPurchase)
      card.append(el("h2", money(overview.current_price) + " / " + (contractMonths===1?t.month:new Intl.NumberFormat(offerLanguage,{style:"unit",unit:"month",unitDisplay:"long"}).format(contractMonths))));
    if (overview.paid_until) {
      card.append(el("p", t.paidUntil + " " + date(overview.paid_until)));
      card.append(el("p", t.daysLeft + ": " + Math.max(0, Math.ceil((Date.parse(overview.paid_until) - Date.now()) / 86400000)), "portal-days-left"));
    }
    if (overview.payment_method)
      card.append(
        el(
          "p",
          overview.payment_method.kind === "SBP"
            ? t.sbpAccount
            : overview.payment_method.label,
        ),
      );
    if (
      overview.auto_renew &&
      overview.next_charge_at &&
      overview.next_charge_price && checkoutAvailable(checkoutContext)
    )
      card.append(
        el(
          "p",
          t.next +
            " " +
            date(overview.next_charge_at) +
            " · " +
            money(overview.next_charge_price),
        ),
      );
    else if (
      !overview.auto_renew &&
      overview.paid_until &&
      !purchasePresentation(overview, currency, null).oneTime
    )
      card.append(el("p", t.noRenewal));
    const paid = ["PREMIUM", "PLATINUM"].includes(overview.plan) && overview.paid_until;
    if (showPurchase && paid) card.append(purchaseCard({ signedIn: true, compact: true }));
    root.append(card);
    if (showPurchase && !paid) root.append(purchaseCard({ signedIn: true }));
    const live = overview.provider_mode === "LIVE" && overview.payment_operations_available;
    if (live && overview.actions.includes("CANCEL")) {
      const stop = button(t.cancelSubscription, cancel);
      stop.classList.add("portal-danger");
      card.append(stop);
    }
    root.append(
      button(t.refresh, load),
      button(t.logout, logout),
    );
  }
  async function logout() {
    await request("/logout", {});
    login();
  }
  function cancel() {
    screen(t.cancelSubscription, overview.auto_renew ? t.cancelText : t.stopReminders);
    if (overview.auto_renew) root.append(el("p", t.stopReminders));
    if (overview.paid_until) root.append(el("p", t.paidUntil + " " + date(overview.paid_until)));
    root.append(el("p", t.newPrice));
    root.append(
      button(t.keep, summary, true),
      button(t.cancelSubscription, () => begin("CANCEL", null, null)),
    );
  }
  async function begin(action, offer_id, payment_route, replaceOperation = null) {
    waitingSince = Date.now();
    redirectedOperation = null;
    checkoutOperation = null;
    returning = false;
    returnedOperation = null;
    history.replaceState(null, "", accountPath + "?currency=" + currency);
    const command = {
      action,
      offer_id,
      payment_route,
      currency: selection && action!=="CANCEL" && !checkoutAvailable(checkoutContext)?"USD":"RUB",
      request_id: crypto.randomUUID(),
      expected_revision: overview.revision,
      checkout_context: checkoutContext,
      ...(selection && action !== "CANCEL" ? {selection} : {}),
      ...(replaceOperation ? { replace_operation_id: replaceOperation } : {}),
    };
    localStorage.setItem(journalKey(), JSON.stringify({ command })); // Before POST; a lost response reuses this exact key.
    await send(command);
  }
  async function send(command) {
    try {
      const operation = await request("/operations", command);
      checkoutOperation = command.action === "CANCEL" ? null : operation.id;
      localStorage.setItem(
        journalKey(),
        JSON.stringify({ operation_id: operation.id }),
      );
      await watch(operation);
    } catch (error) {
      if (rejectedPurchase(error)) {
        localStorage.removeItem(journalKey());
        await load();
      }
      throw error;
    }
  }
  async function watch(operation) {
    if (operation.status !== "PENDING") {
      try {
        localStorage.removeItem(journalKey());
      } catch {
        /* A verified return result remains readable when storage is disabled. */
      }
      const value = await request("/overview");
      overview = value.billing;
      const success = operation.status === "SUCCEEDED";
      history.replaceState(
        null,
        "",
        accountPath +
          (success ? "success/" : "failure/") +
          "?operation=" +
          operation.id,
      );
      screen(
        success ? t.success : t.failure,
        success ? t.successText : t.failureText,
      );
      if (overview.paid_until)
        root.append(el("p", t.paidUntil + " " + date(overview.paid_until)));
      returnedOperation = operation.id;
      returning = true;
      root.append(
        button(
          success ? t.manage : t.retry,
          async () => {
            returnedOperation = null;
            returning = false;
            history.replaceState(
              null,
              "",
              accountPath + "?currency=" + currency,
            );
            await load();
          },
          true,
        ),
      );
      root.append(el("p", t.returnApp));
      returnToApp(true);
      const home = el("a", t.home, "portal-secondary");
      home.href = languagePrefix ? "/" + languagePrefix + "/" : "/";
      root.append(home);
      return;
    }
    if (
      !returning &&
      checkoutOperation === operation.id &&
      operation.redirect_url &&
      redirectedOperation !== operation.id
    ) {
      const destination = providerURL(operation.redirect_url);
      localStorage.setItem(
        journalKey(),
        JSON.stringify({ operation_id: operation.id, redirected: true }),
      );
      redirectedOperation = operation.id;
      location.assign(destination);
      return;
    }
    const visitedProvider = returning || redirectedOperation === operation.id;
    // Canceling an existing recurring agreement requires no checkout navigation.
    const awaitingConfirmation = visitedProvider || overview.auto_renew;
    if (Date.now() - waitingSince >= (awaitingConfirmation ? 90000 : 30000)) {
      return checkoutError(awaitingConfirmation ? t.pendingError : t.checkoutLinkError, operation);
    }
    screen(
      awaitingConfirmation ? t.pending : t.preparing,
      awaitingConfirmation ? t.pendingText : t.preparingText,
    );
    if (checkoutAvailable(checkoutContext) && !overview.auto_renew)
      root.append(button(t.pay, () => startPurchase(), true));
    root.append(button(t.check, () => poll(operation.id)));
    returnToApp();
    const current = generation;
    timer = setTimeout(() => {
      if (current === generation && !document.hidden && !locked)
        void poll(operation.id);
      else if (current === generation) void watch(operation);
    }, 3000);
  }
  async function poll(id) {
    const current = generation;
    try {
      const operation = await request("/operations/" + encodeURIComponent(id));
      if (current === generation) await watch(operation);
    } catch (error) {
      if (current !== generation) return;
      if (error.code === "AUTH_INVALID") login();
      else if (androidReturn) checkoutError(t.pendingError, { id });
      else {
        notify(t.pendingError);
        timer = setTimeout(() => void poll(id), 6000);
      }
    }
  }
  async function renewalFlow(journal) {
    const save = () =>
      sessionStorage.setItem("prettylisa.renewal", JSON.stringify(journal));
    let checkoutRequested = false;
    const submit = () => request("/renewals/pay", {
      token: journal.token, request_id: journal.request_id,
    });
    const pay = async () => {
      clearTimeout(timer);
      generation++;
      if (journal.request_pending) {
        const recovered = await submit();
        journal.request_pending = false;
        journal.operation_id = recovered.id;
        save();
        if (recovered.status === "SUCCEEDED") return show();
      }
      journal.request_id = crypto.randomUUID();
      journal.request_pending = true;
      journal.redirected = false;
      returning = false;
      save();
      const result = await submit();
      journal.request_pending = false;
      journal.operation_id = result.id;
      checkoutRequested = true;
      save();
      await show(result);
    };
    const show = async (submitted = null) => {
      const current = generation;
      const value = await request("/renewals/resolve", {
        token: journal.token,
      });
      if (current !== generation) return;
      const operation = submitted ?? (checkoutRequested && !journal.redirected ? await submit() : value.operation);
      if (current !== generation) return;
      if (operation?.status === "SUCCEEDED") {
        screen(t.success, t.successText);
        root.append(el("p", t.returnApp));
        returnToApp(true);
        sessionStorage.removeItem("prettylisa.renewal");
        return;
      }
      if (operation?.status === "PENDING") {
        journal.operation_id = operation.id;
        save();
        if (checkoutRequested && operation.redirect_url && !journal.redirected && !returning) {
          journal.redirected = true;
          save();
          location.assign(providerURL(operation.redirect_url));
          return;
        }
        const visitedProvider = returning || journal.redirected;
        screen(
          visitedProvider ? t.pending : t.preparing,
          visitedProvider ? t.pendingText : t.preparingText,
        );
        if (value.available) root.append(button(t.pay, pay, true));
        root.append(button(t.check, show));
        timer = setTimeout(() => {
          if (!document.hidden && !locked) void guard(show);
        }, 4000);
        return;
      }
      screen(t.monthAccess, value.available ? null : t.paymentUnavailableTitle);
      root.append(
        el("h2", money(value)),
        el("p", t.paidUntil + " " + date(value.paid_until)),
      );
      if (value.available)
        root.append(
          button(
            t.pay,
            pay,
            true,
          ),
        );
    };
    save();
    await show();
  }
  const fragment = new URLSearchParams(location.hash.slice(1));
  const entryLanguage = fragment.get("language");
  if (["ru", "en", "de", "fr", "es", "zh"].includes(entryLanguage)) {
    if (entryLanguage !== document.documentElement.lang.split("-")[0]) {
      location.replace(
        (entryLanguage === "ru" ? "" : "/" + entryLanguage) + "/account/",
      );
      return;
    }
  }
  const handoff = fragment.get("handoff");
  const renewal = fragment.get("renewal");
  let renewalJournal;
  try {
    renewalJournal = JSON.parse(
      sessionStorage.getItem("prettylisa.renewal") ?? "null",
    );
  } catch {
    /* Optional recovery. */
  }
  if (renewal && /^[A-Za-z0-9_-]{43}$/.test(renewal)) {
    if (renewalJournal?.token !== renewal)
      renewalJournal = { token: renewal, request_id: crypto.randomUUID() };
  } else if (!(
    new URLSearchParams(location.search).get("renewal") === "1" ||
    (returnedOperation && returnedOperation === renewalJournal?.operation_id)
  ))
    renewalJournal = null;
  if (renewalJournal) {
    history.replaceState(null, "", accountPath + "?renewal=1");
    await guard(() => renewalFlow(renewalJournal));
    return;
  }
  history.replaceState(null, "", pagePath());
  await guard(async () => {
    if (handoff) {
      const exchanged = await request("/exchange", { token: handoff });
      if (exchanged.checkout_context) {
        const language = exchanged.checkout_context.language.split("-")[0];
        const chosen = ["ru", "en", "de", "fr", "es", "zh"].includes(language)
          ? language
          : "en";
        if (exchanged.checkout_context.card) {
          autoPay = false;
          offerSource = "";
          nativeChoice = {id: exchanged.checkout_context.card, context: {
            language: chosen, initial_country: exchanged.checkout_context.initial_country ?? null
          }};
        } else if (chosen !== document.documentElement.lang.split("-")[0]) {
          location.replace((chosen === "ru" ? "" : "/" + chosen) + "/account/" + (cancelRequested ? "?action=cancel" : "") + (androidEntry && !directEntry ? "#client=android" : ""));
          return;
        }
      }
    }
    await load();
  });
}
