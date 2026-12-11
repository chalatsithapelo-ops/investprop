import { createFileRoute } from "@tanstack/react-router";
import { LegalPage } from "~/components/LegalPage";
import { LEGAL } from "~/config/legal";

export const Route = createFileRoute("/legal/terms/")({
  component: TermsPage,
});

function TermsPage() {
  return (
    <LegalPage title="Terms of Use">
      <p>
        These terms govern your use of the Investprop website and mobile app (the &ldquo;Platform&rdquo;), operated by {LEGAL.companyName}. By creating an account or using the Platform you agree to them. If you do not agree, do not use the Platform.
      </p>
      {LEGAL.regulatoryStatement ? <p>{LEGAL.regulatoryStatement}</p> : null}

      <h2>1. Eligibility and your account</h2>
      <ul>
        <li>You must be at least 18 years old and able to enter into a binding agreement.</li>
        <li>You must give true and complete information, complete identity verification when asked, and keep your details up to date.</li>
        <li>You are responsible for keeping your password secret and for activity on your account. Tell us at once if you suspect misuse.</li>
        <li>One person, one account. You may not let another person use your account.</li>
      </ul>

      <h2>2. What the Platform is</h2>
      <p>The Platform lets you view property investment opportunities, subscribe for shares in single-property companies, hold and trade those shares with other investors, receive distributions, and use related tools. Each investment is governed by its own documents (offer document, memorandum of incorporation, shareholders&rsquo; agreement and subscription agreement), which you must read before you invest. If they conflict with these terms, those documents prevail for that investment.</p>

      <h2>3. No advice; investment risk</h2>
      <ul>
        <li>Information on the Platform, including AI-generated summaries, projections and calculators, is general information. It is not personal financial, tax or legal advice. You make your own decisions and should take independent advice if unsure.</li>
        <li>Investments can fall in value and you can lose all of your capital. Returns and distributions are not guaranteed. Shares in private companies may be hard to sell.</li>
        <li>Projections and illustrations are estimates based on assumptions that may not hold.</li>
      </ul>

      <h2>4. Your instructions and trading</h2>
      <ul>
        <li>We act only on instructions you give and confirm. A tool that prepares an instruction for you, including the voice assistant, does not carry it out until you confirm it.</li>
        <li>Orders are matched with other investors&rsquo; orders. Trades settle against wallet balances. Price limits, trading halts and checks apply. We do not guarantee that a buyer or seller will be found.</li>
        <li>You may not trade with yourself, manipulate prices, or use the Platform for unlawful purposes.</li>
      </ul>

      <h2>5. Wallet, fees and tax</h2>
      <ul>
        <li>Money you add is recorded in your wallet. Withdrawals are reviewed and paid to a bank account in your own name.</li>
        <li>Fees that apply to you are shown before you confirm a transaction and in each investment&rsquo;s documents. Securities transfer tax and dividends tax are collected as the law requires.</li>
        <li>You are responsible for your own tax affairs.</li>
      </ul>

      <h2>6. Verification and compliance</h2>
      <p>We are required to verify identity and the source of funds, screen against sanctions lists, and report suspicious activity. We may delay, refuse or reverse a transaction, or suspend an account, where the law requires or where we reasonably suspect fraud or a breach of these terms. We will tell you why unless the law prevents us.</p>

      <h2>7. Acceptable use</h2>
      <ul>
        <li>Do not give false information, upload unlawful or harmful content, interfere with the Platform, attempt to access other users&rsquo; data, or reverse-engineer the software.</li>
        <li>Do not use automated tools to scrape the Platform without our written permission.</li>
      </ul>

      <h2>8. AI features</h2>
      <p>AI features can make mistakes. Check important information against the source documents. Do not enter information you do not want processed by our AI providers. See the Privacy Policy for how information is handled.</p>

      <h2>9. Intellectual property</h2>
      <p>The Platform, its software, design and content belong to {LEGAL.companyName} or its licensors. We give you a personal, non-transferable licence to use it as these terms allow. You keep ownership of documents you upload and allow us to use them to provide the service.</p>

      <h2>10. Availability and liability</h2>
      <ul>
        <li>We aim to keep the Platform available but do not promise it will be uninterrupted or error-free. We may change or suspend features.</li>
        <li>We are liable for loss caused by our negligence, fraud or wilful default. We are not liable for loss caused by events beyond our reasonable control, or for investment losses caused by market movements.</li>
        <li>Nothing in these terms excludes or limits a right you have under the Consumer Protection Act, 68 of 2008, or any other law that cannot be excluded.</li>
      </ul>

      <h2>11. Ending your account</h2>
      <p>You can delete your account as described in the Privacy Policy. We may suspend or close an account that breaks these terms or the law. Rights and duties that arose before closing continue.</p>

      <h2>12. Complaints</h2>
      <p>Complaints can be lodged on the Platform or by email to <a className="text-amber-700 underline" href={`mailto:${LEGAL.supportEmail}`}>{LEGAL.supportEmail}</a>. We acknowledge a complaint within five business days and aim to resolve it within six weeks. If you are not satisfied you may approach the relevant ombud or regulator.</p>

      <h2>13. Changes and governing law</h2>
      <p>We may change these terms and will post the new version here with its date; material changes will be notified. Continuing to use the Platform after a change means you accept it. These terms are governed by the law of the Republic of South Africa.</p>
    </LegalPage>
  );
}
