import { StructuredData } from "@/components/analytics/structured-data";
import { publicPageMetadata } from "@/lib/seo/metadata";
import type { Metadata } from "next";
import { PublicNav } from "@/components/home/public-nav";
import { CookiePreferencesButton } from "@/components/privacy/cookie-consent";
import { CONTACT_EMAIL } from "@/lib/community";

export const metadata: Metadata = publicPageMetadata("/privacy");

export default function PrivacyPage() {
  const onHetzner = process.env["NEXT_PUBLIC_SW_HOSTING"] === "hetzner";
  return <div className="sw-home sw-public-site sw-public-site--arcane"><StructuredData path="/privacy" />
    <PublicNav />
    <article id="main-content" className="sw-privacy">
      <h1 className="sw-public-title">Privacy & <em>cookies.</em></h1>
      <p className="sw-public-deck">A guide to the data used by the SwordWeave website.</p>
      <p>Updated 26 November 2026.</p>
      <h2>Essential storage</h2>
      <p>SwordWeave uses Clerk for accounts and sign-in. Its cookies support authentication and account security. Your browser also stores functional settings such as your theme and tool preferences. CookieConsent stores your privacy choice in a cookie named <code>sw_consent</code> for 180 days.</p>
      <h2>Optional analytics</h2>
      <p>Google Analytics measures consented visits, referral sources, and actions such as successful contact submissions, saved characters, book download clicks and Discord invitation clicks. It uses cookies and pseudonymous browser identifiers. We do not send your contact message, email address, account ID, character name or private URL. Only registered campaign labels are retained. Other query parameters and fragments are removed.{!onHetzner && " Vercel Web Analytics measures visits and Speed Insights measures performance."} Analytics loads only after you accept it. Changing your choice stops future events and clears Google Analytics cookies where supported. Data already sent follows the provider’s retention policy. Google event-level retention starts at two months, with advertising features disabled.</p>
      <p>You can keep analytics off and still use the game tools. <CookiePreferencesButton />.</p>
      <h2>Accounts and game content</h2>
      <p>Signing in lets you save and manage content in SwordWeave. The site uses {onHetzner ? "Hetzner" : "Vercel"} hosting, Clerk authentication, and Neon database hosting to provide these features. Cloudflare serves public artwork and book downloads{onHetzner && " and stores private uploads"}. Some icons load through jsDelivr. Content you choose to publish or share can be viewed by others according to its sharing settings.</p>
      <h2>SwordWeave in ChatGPT</h2>
      <p>When you connect SwordWeave in ChatGPT, Clerk signs you in and issues a token for the permissions you grant. If you approve the sign-in permissions, Clerk can share your email address and available profile details, such as your name, username, and avatar, with OpenAI to link your account. SwordWeave checks your access before returning character sheets, rules, or previews.</p>
      <p>ChatGPT may send relevant parts of your conversation and enabled memories when you use the integration. Your ChatGPT settings govern how OpenAI handles that information. <a href="https://help.openai.com/en/articles/11487775-connected-apps-in-chatgpt" target="_blank" rel="noopener noreferrer">ChatGPT apps and data controls</a></p>
      <p>When you ask Companion to prepare a save, SwordWeave stores the proposed change with your account and the affected character, where applicable. This lets you see what you are approving, verifies what you may change, and prevents duplicate saves. Unapproved reviews expire after one day. A progression PDF review and its download expire after one hour. Completed save receipts expire after 30 days, or 90 days for character creation. Approved changes remain in the saved SwordWeave records you manage on the website.</p>
      <p>You can disconnect SwordWeave in ChatGPT settings. Characters stored on SwordWeave and copies you have already downloaded remain available. Use ChatGPT’s controls to manage related chats and memories.</p>
      <h2>Contact messages</h2>
      <p>Your email address, optional name, and message are used to read and respond to your enquiry in the project’s Proton Mail inbox. Website form messages are delivered through SMTP2GO. Email sent directly to the project’s domain addresses is forwarded by Porkbun. Please do not include passwords or sensitive account information.</p>
      <h2>Questions and requests</h2>
      <p>SwordWeave is maintained by Mashu. For privacy questions or a request concerning your account or messages, write to <strong>{CONTACT_EMAIL}</strong> or visit the <a href="/contact">contact page</a>.</p>
      <p>See the privacy policies for <a href="https://policies.google.com/privacy" target="_blank" rel="noopener noreferrer">Google</a> and <a href="https://policies.google.com/technologies/partner-sites" target="_blank" rel="noopener noreferrer">how Google uses information from partner sites</a>, <a href={onHetzner ? "https://www.hetzner.com/legal/privacy-policy/" : "https://vercel.com/legal/privacy-policy"} target="_blank" rel="noopener noreferrer">{onHetzner ? "Hetzner" : "Vercel"}</a>, <a href="https://clerk.com/legal/privacy" target="_blank" rel="noopener noreferrer">Clerk</a>, <a href="https://neon.com/privacy-policy" target="_blank" rel="noopener noreferrer">Neon</a>, <a href="https://www.smtp2go.com/privacy/" target="_blank" rel="noopener noreferrer">SMTP2GO</a>, <a href="https://proton.me/legal/privacy" target="_blank" rel="noopener noreferrer">Proton</a>.</p>
      <p>Privacy controls use <a href="https://github.com/orestbida/cookieconsent" target="_blank" rel="noopener noreferrer">CookieConsent by Orest Bida</a>, bundled with this website under the <a href="/licenses/vanilla-cookieconsent.txt">MIT license</a>.</p>
    </article>
  </div>;
}
