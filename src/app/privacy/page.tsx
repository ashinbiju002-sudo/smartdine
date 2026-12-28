import { TERMS_VERSION } from "@/lib/logic/verification";
import { ABANDONED_DRAFT_DAYS, REJECTED_RETENTION_DAYS, REMOVED_RETENTION_DAYS } from "@/lib/retention";

export const metadata = { title: "Privacy policy" };

export default function PrivacyPage() {
  return (
    <article className="legal-page">
      <h1>Privacy policy</h1>
      <p className="muted">Version {TERMS_VERSION}</p>
      <p>This page explains what SmartDine keeps about diners and restaurant partners, and why.</p>
      <h2>Diners</h2>
      <p>We keep your name, email, optional phone number, food preferences and allergies, bookings, orders, reviews and notifications. A restaurant you book with sees your name, phone number, booking notes, and the diet and allergy details that help it serve you. SmartDine administrators are emailed a copy of each booking with your name, email, phone number, restaurant, time and party size.</p>
      <h2>Restaurant partners</h2>
      <p>We keep your name, business email, mobile number, role, restaurant details and the business documents you upload. We use them to decide whether to list your restaurant and to contact you about it.</p>
      <p>Restaurant details and photos are public once you are listed. Verification documents are never public and are never shown to diners. Only you and SmartDine administrators can open them, and each time an administrator opens one it is recorded.</p>
      <p>We do not ask for Aadhaar or other personal identity documents. Please do not upload them.</p>
      <h2>How long we keep documents</h2>
      <ul>
        <li>While your restaurant is verified, we keep its current documents.</li>
        <li>Documents you replace or remove are deleted after {REMOVED_RETENTION_DAYS} days.</li>
        <li>If an application is rejected and not submitted again, its documents are deleted after {REJECTED_RETENTION_DAYS} days.</li>
        <li>Documents in an unfinished application are deleted after {ABANDONED_DRAFT_DAYS} days without changes.</li>
      </ul>
      <p>We keep the record of decisions, without the files, so that they can be explained later.</p>
      <h2>Services we use</h2>
      <p>Supabase stores the database and files, Vercel runs the website, and Razorpay handles online payments; we do not store card details. Google Gemini may answer questions you type to the dining assistant. Maps are loaded from OpenFreeMap and OpenStreetMap, which receive your network address when you open one.</p>
      <p>The Explore map asks for your location only when you tap a button that needs it. It is used in your browser to show distances. If you ask for directions, your starting point is sent through our server to openrouteservice (HeiGIT) to work out the route. If you press Start, your browser follows your position until you end the trip, arrive or leave the page, and sends it again only when you leave the route and need a new one. We do not store it.</p>
      <h2>Your choices</h2>
      <p>You can correct your profile at any time. To ask for a copy of your information or its deletion, contact the SmartDine administrator. Some booking and payment records may have to be kept by law.</p>
    </article>
  );
}
