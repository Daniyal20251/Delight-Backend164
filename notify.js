// ---------------------- NOTIFICATION SERVICE ----------------------
// Order aane par seller ko: 1) phone push notification  2) email
// Dono free hain. Koi ek fail ho to doosra phir bhi chalta hai.
import webpush from "web-push";
import nodemailer from "nodemailer";
import PushSubscription from "./models/PushSubscription.js";

const SELLER_SITE = process.env.SELLER_SITE_URL || "https://seller.delightpk.shop";

// ---- Web Push setup (VAPID keys env mein honi chahiye) ----
const pushEnabled = !!(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY);
if (pushEnabled) {
  webpush.setVapidDetails(
    process.env.VAPID_SUBJECT || "mailto:admin@delightpk.shop",
    process.env.VAPID_PUBLIC_KEY,
    process.env.VAPID_PRIVATE_KEY
  );
} else {
  console.warn("⚠️ VAPID keys missing: push notifications disabled");
}

// ---- Email setup (Brevo / Gmail / koi bhi SMTP) ----
let mailer = null;
if (process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS) {
  mailer = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: Number(process.env.SMTP_PORT) === 465,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
  });
} else {
  console.warn("⚠️ SMTP settings missing: email notifications disabled");
}

export const getPublicKey = () => process.env.VAPID_PUBLIC_KEY || null;

const esc = (s = "") =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const money = (n) => "Rs " + Number(n || 0).toLocaleString("en-PK");

// ---- Push bhejna ----
export async function sendPushToSeller(sellerPhone, payload) {
  if (!pushEnabled) return { sent: 0, skipped: "push-disabled" };
  const subs = await PushSubscription.find({ sellerPhone });
  let sent = 0;
  await Promise.all(
    subs.map(async (s) => {
      try {
        await webpush.sendNotification(
          { endpoint: s.endpoint, keys: s.keys },
          JSON.stringify(payload),
          { TTL: 60 * 60 * 24, urgency: "high" }
        );
        sent++;
      } catch (err) {
        // 404/410 = device ne permission hata di ya app uninstall: subscription saaf karo
        if (err.statusCode === 404 || err.statusCode === 410) {
          await PushSubscription.deleteOne({ _id: s._id });
        } else {
          console.error("Push error:", err.statusCode, err.body || err.message);
        }
      }
    })
  );
  return { sent };
}

// ---- Email bhejna ----
export async function sendEmail(to, subject, html) {
  if (!mailer || !to) return { sent: false };
  await mailer.sendMail({
    from: process.env.MAIL_FROM || `Delightpk <${process.env.SMTP_USER}>`,
    to,
    subject,
    html,
  });
  return { sent: true };
}

function orderEmailHtml({ order, seller }) {
  const p = order.productData || {};
  return `
  <div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;border:1px solid #eee;border-radius:12px;overflow:hidden">
    <div style="background:#ff6b00;color:#fff;padding:18px 22px;font-size:18px;font-weight:bold">🛒 Naya Order Aya Hai!</div>
    <div style="padding:22px;color:#333;font-size:14px;line-height:1.7">
      <p>Salam <b>${esc(seller.name)}</b>, aapko naya order mila hai.</p>
      <table style="width:100%;border-collapse:collapse">
        <tr><td style="padding:6px 0;color:#888">Order #</td><td><b>${esc(order.id)}</b></td></tr>
        <tr><td style="padding:6px 0;color:#888">Product</td><td>${esc(p.title || p.name || "Product")}</td></tr>
        <tr><td style="padding:6px 0;color:#888">Total</td><td><b>${money(p.total || p.price)}</b></td></tr>
        <tr><td style="padding:6px 0;color:#888">Customer</td><td>${esc(order.buyerName)}</td></tr>
        <tr><td style="padding:6px 0;color:#888">Phone</td><td>${esc(order.buyerPhone)}</td></tr>
        <tr><td style="padding:6px 0;color:#888">Address</td><td>${esc(order.address)}</td></tr>
      </table>
      <p style="text-align:center;margin:24px 0 6px">
        <a href="${SELLER_SITE}/sellerOrders.html" style="background:#ff6b00;color:#fff;text-decoration:none;padding:12px 26px;border-radius:8px;font-weight:bold">Order Dekhein</a>
      </p>
    </div>
  </div>`;
}

// ---- Main function: naya order aane par call hoga ----
// NOTE: Vercel serverless mein response ke baad kaam rukk jata hai,
// is liye is function ko `await` karna zaroori hai.
export async function notifySellerNewOrder(order, seller) {
  const p = order.productData || {};
  const title = `🛒 Naya Order #${String(order.id).slice(-5)}`;
  const body = `${order.buyerName} • ${p.title || p.name || "Product"} • ${money(p.total || p.price)}`;

  const jobs = [
    sendPushToSeller(order.sellerPhone, {
      title,
      body,
      url: "/sellerOrders.html",
      tag: `order-${order.id}`,
    }),
  ];
  if (seller?.email && seller.notifyEmail !== false) {
    jobs.push(
      sendEmail(seller.email, `${title} - ${money(p.total || p.price)}`, orderEmailHtml({ order, seller }))
    );
  }
  const results = await Promise.allSettled(jobs);
  results.forEach((r) => r.status === "rejected" && console.error("Notify error:", r.reason?.message));
  return results;
}
