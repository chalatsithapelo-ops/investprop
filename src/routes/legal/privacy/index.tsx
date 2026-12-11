import { createFileRoute } from "@tanstack/react-router";
import { LegalPage } from "~/components/LegalPage";
import { LEGAL } from "~/config/legal";

export const Route = createFileRoute("/legal/privacy/")({
  component: PrivacyPage,
});

function PrivacyPage() {
  return (
    <LegalPage title="Privacy Policy">
      <p>
        This policy explains what personal information {LEGAL.companyName} (&ldquo;Investprop&rdquo;, &ldquo;we&rdquo;) collects through the Investprop website and mobile app, why we collect it, who we share it with, and the rights you have under the Protection of Personal Information Act, 4 of 2013 (POPIA).
      </p>
      <p>
        {LEGAL.registeredAddress ? `Registered address: ${LEGAL.registeredAddress}. ` : ""}
        {LEGAL.informationOfficer ? `Information Officer: ${LEGAL.informationOfficer}. ` : ""}
        Privacy requests: <a className="text-amber-700 underline" href={`mailto:${LEGAL.privacyEmail}`}>{LEGAL.privacyEmail}</a>.
      </p>

      <h2>1. Information we collect</h2>
      <ul>
        <li><strong>Account details:</strong> name, email address, phone number, password (stored only as a one-way hash) and your role (investor, property owner and so on).</li>
        <li><strong>Identity and FICA information:</strong> ID or passport number, date of birth, residential address, tax number, company details, and the identity, proof-of-address and bank documents you upload.</li>
        <li><strong>Investment and financial information:</strong> investments, share holdings, trades, wallet balance and transactions, withdrawal bank details, distributions, tax withheld, and your answers to the appropriateness questionnaire.</li>
        <li><strong>Property information you submit:</strong> sale proposals, partnership applications, photographs and documents.</li>
        <li><strong>AI features:</strong> the questions you ask, the replies, and notes the AI Property Office saves to help you across sessions. If you use voice, your speech is streamed to our voice and AI providers to produce a reply; we keep the text transcript and technical session data such as duration and errors.</li>
        <li><strong>Device and usage information:</strong> push-notification tokens, device type, IP address, log and audit records of actions taken on your account.</li>
        <li><strong>Payments:</strong> payment references and status. Card and bank details are entered with our payment provider and are not stored by us.</li>
      </ul>

      <h2>2. Why we use it</h2>
      <ul>
        <li>To open and run your account, verify your identity and comply with the Financial Intelligence Centre Act, 38 of 2001 (FICA) and other financial-sector laws.</li>
        <li>To process investments, trades, wallet movements and distributions, and to keep the securities register of each company.</li>
        <li>To check suitability, prevent fraud and money laundering, and screen against sanctions lists.</li>
        <li>To send service messages, statements, tax information and, where you have not opted out, insights and deal alerts.</li>
        <li>To provide AI-assisted summaries and the voice assistant you choose to use.</li>
        <li>To meet legal, tax, audit and regulatory duties, and to handle complaints and disputes.</li>
      </ul>

      <h2>3. Who we share it with</h2>
      <p>We share information only as needed to provide the service, and require each provider to protect it.</p>
      <ul>
        <li><strong>Payment and banking providers</strong> (for example Paystack) to take payments and pay out money.</li>
        <li><strong>Hosting and infrastructure providers</strong> (servers, storage, backups and content delivery).</li>
        <li><strong>Communication providers</strong> for email and push notifications (for example Resend and Google Firebase).</li>
        <li><strong>AI and voice providers</strong> that process the text or speech you send to AI features.</li>
        <li><strong>Conveyancers, bond originators and other partners,</strong> only when you ask us to introduce you or apply through them.</li>
        <li><strong>Companies you invest in</strong> and their auditors, which need your name and holding for the securities register.</li>
        <li><strong>Regulators, tax authorities and law enforcement</strong> where the law requires or allows it.</li>
      </ul>
      <p>We do not sell your personal information.</p>

      <h2>4. Where it is processed</h2>
      <p>Our servers are located in the European Union. Some providers process information outside South Africa. Where we send personal information abroad, we do so only to recipients subject to a law, binding rules or an agreement that gives a level of protection similar to POPIA, or with your consent, as POPIA section 72 requires.</p>

      <h2>5. How long we keep it</h2>
      <p>FICA and the Companies Act require us to keep identity and verification records, transaction records and the securities register for at least five years after the relationship ends. We keep other information only while your account is active or as long as we need it for the purpose it was collected. When we no longer need it, we delete it or make it anonymous.</p>

      <h2>6. Your rights</h2>
      <ul>
        <li>Ask what personal information we hold about you and get a copy.</li>
        <li>Ask us to correct or update it.</li>
        <li>Object to processing, or withdraw consent where we rely on it. Withdrawal does not affect processing done before.</li>
        <li>Opt out of marketing and AI digest emails in your settings.</li>
        <li>Ask us to delete your account (section 7).</li>
        <li>Complain to the Information Regulator (South Africa) at inforeg.org.za, after raising it with us.</li>
      </ul>

      <h2>7. Deleting your account</h2>
      <p>
        You can delete your account in the app (Profile &rarr; Delete account) or on the website at <a className="text-amber-700 underline" href="/account-deletion">investprop.io/account-deletion</a>. Before an account can be deleted, you must have no shares, no wallet balance and no open orders, withdrawals, applications or complaints. When we delete the account we remove your notifications, AI conversations and memory, push tokens, saved alerts and preferences, and you can no longer sign in. Identity, verification and transaction records, and your name on the securities register, are kept and locked for the legal retention period above, and are used only to meet legal duties.
      </p>

      <h2>8. Security</h2>
      <p>We use encryption in transit, hashed passwords, role-based access, audit logs and access controls. No system is perfectly secure. If a breach affects your information we will notify you and the Information Regulator as POPIA requires.</p>

      <h2>9. Children</h2>
      <p>The service is for people aged 18 and over. We do not knowingly collect information from children.</p>

      <h2>10. Changes</h2>
      <p>We may update this policy. We will post the new version here with its date, and tell you about material changes.</p>

      <h2>Contact</h2>
      <p>Questions or requests: <a className="text-amber-700 underline" href={`mailto:${LEGAL.privacyEmail}`}>{LEGAL.privacyEmail}</a> or <a className="text-amber-700 underline" href={`mailto:${LEGAL.supportEmail}`}>{LEGAL.supportEmail}</a>.</p>
    </LegalPage>
  );
}
