import { inr } from "@/lib/format";
import { MAX_FEATURED, PRO_GRACE_DAYS, PRO_PRICE } from "@/lib/logic/plan";
import { TERMS_VERSION } from "@/lib/logic/verification";

export const metadata = { title: "Partner terms" };

export default function PartnerTermsPage() {
  return (
    <article className="legal-page">
      <h1>Partner terms</h1>
      <p className="muted">Version {TERMS_VERSION}</p>
      <p>These terms apply to restaurants that apply to be listed on SmartDine and to the people who manage them.</p>
      <h2>Who can apply</h2>
      <p>You must own the restaurant or be authorised in writing to act for it. You are responsible for keeping your sign-in details private and for what is done with your account.</p>
      <h2>Your information</h2>
      <p>The details and documents you give us must be true, current and your own to share. Tell us when a licence is renewed, withdrawn or changed, or when the business changes hands.</p>
      <h2>Verification</h2>
      <p>An administrator reviews your application before your restaurant is listed. We may ask for more information, decline an application, or withdraw a verification, and we will give you the reason.</p>
      <p>The SmartDine Verified badge means we checked the business details you gave us. It is not a government certification and does not guarantee food quality or safety. Do not present it as either.</p>
      <h2>Running your listing</h2>
      <ul>
        <li>Keep your menu, prices, ingredients, allergens and opening hours correct.</li>
        <li>Honour confirmed bookings, pre-orders and deals, or cancel them through SmartDine as early as you can.</li>
        <li>Hold the licences your business needs and follow food safety, tax and consumer law.</li>
        <li>Use guest details only to serve their booking.</li>
      </ul>
      <h2>SmartDine Pro</h2>
      <p>Pro is an optional paid plan. You can list your restaurant and take bookings without it.</p>
      <ul>
        <li>Pro costs {inr(PRO_PRICE)} a month. You pay the first month when you subscribe, then Razorpay charges the same amount every month by the card or UPI autopay you approved.</li>
        <li>You can turn autopay off at any time under Plan &amp; Billing. You are not charged again, and Pro stays on until the end of the month you paid for.</li>
        <li>If a renewal fails, Razorpay may try again. Pro ends {PRO_GRACE_DAYS} days after the paid month if the payment has not gone through.</li>
        <li>Pro restaurants show a Pro badge. Up to {MAX_FEATURED} of them appear first in the standard restaurant list, marked as Featured. If more restaurants have Pro, the highest rated ones that match the diner&apos;s filters are shown there, so a featured place is not guaranteed.</li>
        <li>Pro does not affect verification, ratings, reviews or search results.</li>
        <li>If your listing is suspended, Pro is not renewed.</li>
      </ul>
      <h2>Suspension</h2>
      <p>We may suspend a listing that is misleading, unsafe, unlicensed or breaks these terms. New bookings, online payments and QR check-in stop while it is suspended. Guests can still cancel existing bookings and receive refunds that are due.</p>
      <h2>Changes</h2>
      <p>If these terms change, you will be asked to accept the new version the next time you submit an application. The version you accepted is kept with your application.</p>
    </article>
  );
}
