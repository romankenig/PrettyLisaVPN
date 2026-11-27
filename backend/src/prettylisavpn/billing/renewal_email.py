"""Brand email composition; no provider names or tracking links."""

from datetime import UTC
from html import escape

from prettylisavpn.billing.platega_model import BillingRenewalNoticeRecord
from prettylisavpn.emailing.domain import OutboundEmail

COPY = {
    "ru": (
        (
            "Подписка скоро заканчивается",
            "До окончания осталось 6 часов",
            "Будем рады вашему возвращению",
        ),
        (
            "Через сутки закончится ваша подписка PrettyLisaVPN.",
            "Осталось 6 часов. Продлите сейчас, чтобы сохранить PREMIUM без перерыва.",
            "Жаль, что ваша подписка PrettyLisaVPN закончилась. Будем рады видеть вас снова!",
        ),
        "Оплаченный доступ до",
        "Ещё один календарный месяц",
        "Продлить на месяц",
        "Вернуться",
        "Автоматического списания нет. При продлении оставшийся срок сохраняется.",
        "Ссылка действует 7 дней после окончания подписки.",
    ),
    "en": (
        ("Your subscription ends soon", "Only 6 hours remain", "We would love to welcome you back"),
        (
            "Your PrettyLisaVPN subscription ends in 24 hours.",
            "Only 6 hours remain. Renew now to keep uninterrupted PREMIUM access.",
            "Your PrettyLisaVPN subscription has ended. We would love to see you again!",
        ),
        "Paid access until",
        "One more calendar month",
        "Renew for a month",
        "Come back",
        "There is no automatic charge. Renewal preserves your remaining paid time.",
        "The link is valid for 7 days after your subscription ends.",
    ),
    "de": (
        ("Dein Abo endet bald", "Nur noch 6 Stunden", "Wir freuen uns auf deine Rückkehr"),
        (
            "Dein PrettyLisaVPN-Abo endet in 24 Stunden.",
            "Nur noch 6 Stunden. Verlängere jetzt, um PREMIUM ohne Unterbrechung zu nutzen.",
            "Schade, dass dein PrettyLisaVPN-Abo beendet ist. Wir freuen uns, dich wiederzusehen!",
        ),
        "Bezahlt bis",
        "Ein weiterer Kalendermonat",
        "Um einen Monat verlängern",
        "Zurückkehren",
        "Keine automatische Abbuchung. Die verbleibende Laufzeit bleibt erhalten.",
        "Der Link gilt bis 7 Tage nach Abo-Ende.",
    ),
    "fr": (
        (
            "Votre abonnement expire bientôt",
            "Il ne reste que 6 heures",
            "Nous serons ravis de vous revoir",
        ),
        (
            "Votre abonnement PrettyLisaVPN expire dans 24 heures.",
            "Plus que 6 heures. Renouvelez pour conserver PREMIUM sans interruption.",
            "Votre abonnement PrettyLisaVPN a pris fin. Nous serons ravis de vous retrouver !",
        ),
        "Accès payé jusqu’au",
        "Un mois calendaire de plus",
        "Renouveler pour un mois",
        "Revenir",
        "Aucun prélèvement automatique. Le temps payé restant est conservé.",
        "Le lien est valable 7 jours après la fin de l’abonnement.",
    ),
    "es": (
        ("Tu suscripción termina pronto", "Solo quedan 6 horas", "Nos encantará que vuelvas"),
        (
            "Tu suscripción a PrettyLisaVPN termina en 24 horas.",
            "Solo quedan 6 horas. Renueva ahora para mantener PREMIUM sin interrupciones.",
            "Tu suscripción a PrettyLisaVPN ha terminado. ¡Nos encantará verte de nuevo!",
        ),
        "Acceso pagado hasta",
        "Un mes natural más",
        "Renovar un mes",
        "Volver",
        "No hay cobros automáticos. La renovación conserva el tiempo pagado restante.",
        "El enlace es válido durante 7 días después del fin de la suscripción.",
    ),
    "zh": (
        ("您的订阅即将到期", "仅剩6小时", "期待您再次回来"),
        (
            "您的 PrettyLisaVPN 订阅将在24小时后到期。",
            "仅剩6小时。立即续订，继续享受不间断的 PREMIUM 服务。",
            "很遗憾您的 PrettyLisaVPN 订阅已到期。期待再次见到您！",
        ),
        "付费服务截止时间",
        "再延长一个自然月",
        "续订一个月",
        "返回",
        "不会自动扣款。续订会保留剩余付费时长。",
        "链接在订阅到期后7天内有效。",
    ),
}


def reminder_email(
    recipient: str, notice: BillingRenewalNoticeRecord, amount: int
) -> OutboundEmail:
    language = notice.language.split("-")[0]
    language = language if language in COPY else "en"
    titles, leads, until, month, renew, back, terms, expiry = COPY[language]
    stage = notice.stage or "DAY"
    index = {"DAY": 0, "SIX_HOURS": 1, "EXPIRED": 2}[stage]
    prefix = "" if language == "ru" else "/" + language
    url = notice.website_origin + prefix + "/account/#renewal=" + notice.token
    deadline = notice.paid_until.astimezone(UTC).strftime("%Y-%m-%d %H:%M UTC")
    price = f"{amount / 100:.2f} RUB"
    title, lead = titles[index], leads[index]
    action = back if stage == "EXPIRED" else renew
    text = f"{lead}\n{until}: {deadline}.\n{month}: {price}.\n{action}: {url}\n\n{terms}\n{expiry}"
    logo = notice.website_origin + "/assets/brand-mark.png"
    html = f'''<!doctype html><html lang="{language}"><head>
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>@font-face{{font-family:Rubik;src:url('{notice.website_origin}/assets/Rubik.ttf')}}
@media(max-width:480px){{.content{{padding:24px!important}}}}</style></head>
<body style="margin:0;padding:24px
12px;background:#e4e4e4;color:#010101;font-family:Rubik,Arial,sans-serif">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center">
<table role="presentation" width="600" cellspacing="0" cellpadding="0"
style="width:100%;max-width:600px;background:#fff;border-radius:24px;overflow:hidden">
<tr><td style="padding:24px 32px;background:#2c016d;color:#e4e4e4;font-size:24px;font-weight:700">
<img src="{logo}" width="36" height="48" alt=""
style="vertical-align:middle;margin-right:12px;object-fit:contain;background:#e4e4e4;border-radius:8px">PrettyLisaVPN</td></tr>
<tr><td class="content" style="padding:36px">
<h1 style="margin:0 0 20px;font-size:28px;line-height:1.25;color:#2c016d">{escape(title)}</h1>
<p style="font-size:17px;line-height:1.6">{escape(lead)}</p>
<p style="font-size:16px;line-height:1.6">{escape(until)}:<br><strong>{deadline}</strong></p>
<p style="font-size:18px;color:#2c016d">{escape(month)}: <strong>{price}</strong></p>
<a href="{escape(url, quote=True)}" style="display:block;text-align:center;margin:28px
0;padding:18px
20px;border-radius:14px;background:#51d6ca;color:#2c016d;font-size:18px;font-weight:700;text-decoration:none">{escape(action)}</a>
<p style="font-size:14px;line-height:1.6;color:#5b5b5b">{escape(terms)}</p>
<p style="font-size:13px;line-height:1.6;color:#5b5b5b">{escape(expiry)}</p>
</td></tr><tr><td style="padding:20px 32px;background:#2c016d;color:#e4e4e4;font-size:13px">
PrettyLisaVPN · <a href="mailto:help@prettylisavpn.com"
style="color:#51d6ca">help@prettylisavpn.com</a>
</td></tr></table></td></tr></table></body></html>'''
    return OutboundEmail(
        recipient=recipient, subject=f"PrettyLisaVPN — {title}", text_body=text, html_body=html
    )
