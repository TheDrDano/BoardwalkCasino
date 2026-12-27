import "server-only";

/**
 * Sending email.
 *
 * ============================================================================
 * ONE RESEND ACCOUNT FOR THE WHOLE ESTATE, ONE VERIFIED SENDING DOMAIN.
 * ============================================================================
 *
 * The key and the from-address come from the environment and are the same ones
 * BIG Studio uses. The domain in MAIL_FROM (`update.otmstudio.xyz`) is the one
 * verified in Resend — sending from `casino.otmstudio.xyz` would simply be
 * rejected, however much more sense it appears to make. Only the display name
 * differs, so a player sees "BIG Studio" rather than the estate name.
 *
 * NO PROVIDER CONFIGURED IS A SUPPORTED STATE. `send` reports whether it
 * delivered and never throws; with nothing configured the message is written to
 * the log instead. That mattered when the key was missing and still matters
 * during an outage: the caller decides what a failure means, and for a signup
 * code the answer is "say so plainly", not "crash".
 *
 * EVERY MESSAGE IS SENT AS BOTH text AND html. A text-only email looks like a
 * system alert; an html-only one is blank in a client that refuses html, and is
 * more likely to be filtered. Both, always.
 */

const API_KEY = process.env.RESEND_API_KEY ?? "";
const FROM = process.env.MAIL_FROM ?? "";
const REPLY_TO = process.env.MAIL_REPLY_TO ?? "";

/** Is there anywhere to actually send a message? */
export function mailConfigured(): boolean {
  return Boolean(API_KEY && FROM);
}

export type SendResult = { delivered: boolean; reason?: string };

export async function send(
  to: string,
  subject: string,
  text: string,
  html?: string,
): Promise<SendResult> {
  if (!mailConfigured()) {
    console.warn(`[mail] no provider configured — would have sent to ${to}: ${subject}\n${text}`);
    return { delivered: false, reason: "no provider configured" };
  }

  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        authorization: `Bearer ${API_KEY}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        from: FROM,
        to,
        subject,
        text,
        ...(html ? { html } : {}),
        ...(REPLY_TO ? { reply_to: REPLY_TO } : {}),
      }),
      signal: AbortSignal.timeout(10_000),
    });

    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      console.error(`[mail] resend returned ${response.status}: ${detail.slice(0, 200)}`);
      return { delivered: false, reason: `provider returned ${response.status}` };
    }

    return { delivered: true };
  } catch (error) {
    console.error("[mail] send failed:", (error as Error).message);
    return { delivered: false, reason: "send failed" };
  }
}

/* -------------------------------------------------------------------------- */
/* Presentation                                                                */
/* -------------------------------------------------------------------------- */

/** Escapes anything that came from a person before it goes into html. */
function escape(value: string): string {
  return String(value).replace(
    /[&<>"']/g,
    (character) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]!,
  );
}

/**
 * The shell every message is poured into.
 *
 * ============================================================================
 * TABLES AND INLINE STYLES, BECAUSE EMAIL IS NOT THE WEB.
 * ============================================================================
 *
 * Outlook renders with Word's engine: no flexbox, no grid, no external
 * stylesheets, and `<style>` blocks stripped by several clients including
 * Gmail's mobile apps. So the layout is a table, every rule is an inline
 * `style`, and the whole thing is one file with no images to load — which also
 * means it renders identically with remote content blocked, which most clients
 * do by default.
 *
 * The dark navy band at the top is the only branding. A logo would have to be
 * an image, and an image that does not load leaves a broken box at the top of a
 * message about somebody's account.
 */
function shell(title: string, body: string): string {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escape(title)}</title></head>
<body style="margin:0;padding:0;background:#faf7f2;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"
  style="background:#faf7f2;padding:28px 12px;">
<tr><td align="center">

  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"
    style="max-width:520px;background:#fffdfa;border-radius:14px;overflow:hidden;
    border:1px solid #f0e6d8;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',
    Roboto,Helvetica,Arial,sans-serif;">

    <tr><td style="background:#1b2340;padding:18px 24px;">
      <span style="color:#ffd166;font-size:17px;font-weight:800;letter-spacing:-0.01em;">
        BIG Studio</span>
      <span style="color:rgba(255,255,255,0.55);font-size:12px;padding-left:8px;">
        play-money arcade</span>
    </td></tr>

    <tr><td style="padding:26px 24px 8px;">${body}</td></tr>

    <tr><td style="padding:16px 24px 22px;">
      <div style="border-top:1px solid #f0e6d8;padding-top:14px;color:#8b8175;font-size:11.5px;
        line-height:1.6;">
        BIG Studio is a play-money arcade. There is no real money in it, nothing to deposit and
        nothing to withdraw.<br>
        A BIG Studio project.
      </div>
    </td></tr>

  </table>
</td></tr></table>
</body></html>`;
}

const H1 = "margin:0 0 12px;font-size:20px;line-height:1.3;color:#2f2a24;font-weight:800;";
const P = "margin:0 0 14px;font-size:15px;line-height:1.65;color:#4a423a;";
const MUTED = "margin:0 0 6px;font-size:12.5px;line-height:1.6;color:#8b8175;";

/**
 * The signup code.
 *
 * The digits are the whole message, so they are the biggest thing on the page
 * and are selectable text rather than an image — people copy them.
 */
export function signupCodeEmail(code: string, username: string) {
  const safeName = escape(username);

  return {
    subject: `${code} is your BIG Studio code`,
    text: [
      `Your BIG Studio code is ${code}.`,
      "",
      `Enter it on the site to finish creating the account "${username}". It is good for one hour.`,
      "",
      "Until the code is entered, no account exists — if this was not you, nothing has been",
      "created and you can ignore this message.",
      "",
      "BIG Studio is a play-money arcade. There is no real money in it, nothing to deposit and",
      "nothing to withdraw.",
    ].join("\n"),
    html: shell(
      "Your BIG Studio code",
      `<h1 style="${H1}">Confirm your email</h1>
<p style="${P}">Enter this code to finish creating <strong style="color:#2f2a24;">${safeName}</strong>.</p>

<div style="margin:18px 0 20px;text-align:center;">
  <div style="display:inline-block;background:#fff8e8;border:2px solid #f5e0b0;border-radius:12px;
    padding:14px 26px;font-size:32px;letter-spacing:0.28em;font-weight:800;color:#2f2a24;
    font-family:'SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace;">${escape(code)}</div>
</div>

<p style="${P}">The code is good for one hour.</p>
<p style="${MUTED}"><strong style="color:#5a5147;">Until it is entered, no account exists.</strong>
If this was not you, nothing has been created and you can ignore this message.</p>`,
    ),
  };
}

/**
 * An operator writing to a player.
 *
 * The body is plain text typed into the panel and is ESCAPED, not rendered as
 * html — an operator composing a message is not a reason to let markup into an
 * email, and one stray angle bracket would otherwise break the layout.
 */
export function operatorEmail(subject: string, body: string, username: string) {
  const safeName = escape(username);
  const paragraphs = body
    .split(/\n{2,}/)
    .map((block) => `<p style="${P}">${escape(block).replace(/\n/g, "<br>")}</p>`)
    .join("\n");

  return {
    subject,
    text: [`Hello ${username},`, "", body, "", "— The BIG Studio team"].join("\n"),
    html: shell(
      subject,
      `<h1 style="${H1}">${escape(subject)}</h1>
<p style="${P}">Hello ${safeName},</p>
${paragraphs}
<p style="${MUTED}">You are receiving this because you have a BIG Studio account.</p>`,
    ),
  };
}
