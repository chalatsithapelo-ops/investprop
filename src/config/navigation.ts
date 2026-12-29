import type { UserRole } from "@prisma/client";
import type { LucideIcon } from "lucide-react";
import {
  Building2,
  TrendingUp,
  Home,
  Building,
  DollarSign,
  BarChart3,
  Target,
  Upload,
  Plus,
  Settings,
  Landmark,
  Gavel,
  Wallet,
  BadgeDollarSign,
  FileText,
  Calculator,
  ShieldCheck,
  Shield,
  ArrowUpDown,
  FolderOpen,
  CreditCard,
  BookOpen,
  Scale,
  Zap,
  Send,
  ClipboardList,
  Award,
  Users,
  HardHat,
  Activity,
  Database,
  GitBranch,
  Inbox,
  Receipt,
  FileBarChart,
  BellRing,
  Sparkles,
  TrendingDown,
  CalendarDays,
  ListChecks,
} from "lucide-react";

/**
 * Represents a navigation link in the application
 */
export type NavigationLink = {
  label: string;
  to: string;
  icon?: LucideIcon;
  roles?: UserRole[]; // If undefined, visible to all authenticated users
  description?: string;
  /** Hide from ADMIN even though admins are a superset of every role.
   *  Used for client/investor-facing areas (e.g. Plans) that admins manage
   *  through the dedicated Admin menu instead. */
  hideFromAdmin?: boolean;
};

/**
 * Main navigation links shown in the navbar
 */
export const mainNavigationLinks: NavigationLink[] = [
  {
    label: "AI Property Office",
    to: "/ai-office",
    icon: Sparkles,
    description: "Research specialists, live evidence and approval-only office tasks",
  },
  {
    label: "Dashboard",
    to: "/dashboard",
    icon: Building2,
    roles: ["DEVELOPMENT_MANAGER", "PROJECT_MANAGER", "INVESTOR", "PROPERTY_OWNER"],
  },
  {
    label: "Property Flips",
    to: "/flips",
    icon: TrendingUp,
    roles: ["DEVELOPMENT_MANAGER", "PROJECT_MANAGER", "INVESTOR"],
  },
  {
    label: "Rental Bonds",
    to: "/rentals",
    icon: Home,
    roles: ["DEVELOPMENT_MANAGER", "PROJECT_MANAGER", "INVESTOR"],
  },
  {
    label: "Developments",
    to: "/developments",
    icon: Building,
    roles: ["DEVELOPMENT_MANAGER", "PROJECT_MANAGER", "INVESTOR"],
  },
  {
    label: "Financial Models",
    to: "/financial-models",
    icon: Calculator,
    roles: ["DEVELOPMENT_MANAGER", "PROJECT_MANAGER", "INVESTOR"],
    description: "Model profitability for shopping centre, affordable housing & rental developments",
  },
  {
    label: "Investments",
    to: "/investments",
    icon: DollarSign,
    roles: ["DEVELOPMENT_MANAGER", "PROJECT_MANAGER", "INVESTOR"],
  },
  {
    label: "Metrics",
    to: "/metrics",
    icon: BarChart3,
    roles: ["DEVELOPMENT_MANAGER", "PROJECT_MANAGER", "INVESTOR"],
  },
  {
    label: "Project Management",
    to: "/project-management",
    icon: Target,
    roles: ["DEVELOPMENT_MANAGER", "PROJECT_MANAGER"],
  },
  {
    label: "Project Readiness",
    to: "/admin/development-readiness",
    icon: HardHat,
    roles: ["DEVELOPMENT_MANAGER", "PROJECT_MANAGER"],
    description: "Feasibility gates, professional team (QS, town planner…) & statutory approvals",
  },
  {
    label: "Contractor Management",
    to: "/contractor-management",
    icon: HardHat,
    roles: ["DEVELOPMENT_MANAGER", "PROJECT_MANAGER"],
  },
  {
    label: "Contractor Portal",
    to: "/contractor-portal",
    icon: Upload,
    roles: ["CONTRACTOR"],
  },
  {
    label: "Partner Portal",
    to: "/partner-portal",
    icon: Landmark,
    roles: ["BOND_ORIGINATOR", "CONVEYANCER"],
    description: "Bond-originator application queue and partner referral leads",
  },
  {
    label: "Conveyancer Portal",
    to: "/conveyancer-portal",
    icon: Scale,
    roles: ["CONVEYANCER"],
    description: "Transfer & registration matters through the Deeds Office pipeline",
  },
  {
    label: "Compliance Portal",
    to: "/compliance",
    icon: ShieldCheck,
    roles: ["COMPLIANCE_OFFICER", "DEVELOPMENT_MANAGER", "PROJECT_MANAGER", "ADMIN"],
    description: "FSCA / FICA / POPIA audit of the platform with reports for the admin team",
  },
  {
    label: "Securities Register",
    to: "/securities-register",
    icon: BookOpen,
    roles: ["COMPLIANCE_OFFICER", "DEVELOPMENT_MANAGER", "PROJECT_MANAGER", "ADMIN"],
    description: "Live statutory register of shareholders, certificates and share movements for each SPV",
  },
  {
    label: "Investment Opportunities",
    to: "/investments/opportunities",
    icon: TrendingUp,
    roles: ["INVESTOR"],
  },
  {
    label: "My Investments",
    to: "/investments/my-contributions",
    icon: DollarSign,
    roles: ["INVESTOR"],
  },
  {
    label: "Investment Payments",
    to: "/investments/payments",
    icon: CreditCard,
    roles: ["INVESTOR"],
    description: "Complete approved investment payments and upload proof of payment",
  },
  {
    label: "Investment Preferences",
    to: "/investments/preferences",
    icon: Settings,
    roles: ["INVESTOR"],
  },
  {
    label: "Home Loan Prequalification",
    to: "/finance/prequalify",
    icon: Landmark,
    roles: ["INVESTOR"],
    description: "Get an indicative home-loan affordability estimate for property deals",
  },
  {
    label: "Home Loan Applications",
    to: "/finance/home-loan",
    icon: Landmark,
    roles: ["INVESTOR"],
    description: "Track your multi-bank home-loan applications and compare bank offers",
  },
  {
    label: "My Certificates",
    to: "/investments/certificates",
    icon: Award,
    roles: ["INVESTOR"],
    description: "View your share certificates for fractional property investments",
  },
  {
    label: "Funding Campaigns",
    to: "/funding-campaigns",
    icon: Target,
    roles: ["DEVELOPMENT_MANAGER"],
  },
  {
    label: "Certificate Management",
    to: "/admin/certificates",
    icon: Shield,
    roles: ["DEVELOPMENT_MANAGER", "PROJECT_MANAGER"],
    description: "Validate, track, and manage share certificates internally",
  },
  {
    label: "FICA Verification",
    to: "/admin/fica-verification",
    icon: ShieldCheck,
    roles: ["DEVELOPMENT_MANAGER", "PROJECT_MANAGER", "COMPLIANCE_OFFICER"],
    description: "Verify investor identities and track FICA compliance status",
  },
  {
    label: "Admin Dashboard",
    to: "/admin",
    icon: Shield,
    roles: ["DEVELOPMENT_MANAGER", "ADMIN"],
    description: "User management, stats and all admin tools",
  },
  {
    label: "Action Required",
    to: "/admin/action-required",
    icon: Inbox,
    roles: ["DEVELOPMENT_MANAGER", "ADMIN"],
    description: "Everything needing admin attention in one inbox",
  },
  {
    label: "Distress Watchlist",
    to: "/admin/ai-distress",
    icon: Activity,
    roles: ["DEVELOPMENT_MANAGER", "ADMIN"],
    description: "AI early-warning scores for deals trending toward trouble",
  },
  {
    label: "Distressed Alerts",
    to: "/admin/distressed-alerts",
    icon: BellRing,
    roles: ["DEVELOPMENT_MANAGER", "ADMIN"],
    description: "Trigger subscriber distressed-deal alert emails",
  },
  {
    label: "Team Performance",
    to: "/admin/team",
    icon: Users,
    roles: ["DEVELOPMENT_MANAGER", "ADMIN"],
    description: "Per-manager delivery scorecards for internal oversight",
  },
  {
    label: "All Investments",
    to: "/admin/investments",
    icon: DollarSign,
    roles: ["DEVELOPMENT_MANAGER", "PROJECT_MANAGER", "ADMIN", "COMPLIANCE_OFFICER"],
    description: "Who invested in what property, for how much — platform-wide",
  },
  {
    label: "People Directory",
    to: "/admin/directory",
    icon: Users,
    roles: ["DEVELOPMENT_MANAGER", "PROJECT_MANAGER", "ADMIN", "COMPLIANCE_OFFICER"],
    description: "All investors, owners, conveyancers, bond originators & compliance",
  },
  {
    label: "Audit Log",
    to: "/admin/audit-log",
    icon: ShieldCheck,
    roles: ["DEVELOPMENT_MANAGER", "ADMIN", "COMPLIANCE_OFFICER"],
    description: "Immutable POPIA-grade trail of every privileged action",
  },
  {
    label: "System Health",
    to: "/admin/system-health",
    icon: Activity,
    roles: ["ADMIN"],
    description: "Live system metrics, queue depths and recent activity",
  },
  {
    label: "Platform Revenue",
    to: "/admin/revenue",
    icon: DollarSign,
    roles: ["ADMIN", "DEVELOPMENT_MANAGER"],
    description: "Track every platform fee earned and tune fee rates",
  },
  {
    label: "Subscriptions",
    to: "/admin/subscriptions",
    icon: CreditCard,
    roles: ["ADMIN", "DEVELOPMENT_MANAGER"],
    description: "SaaS plan performance, MRR and recent payments",
  },
  {
    label: "Reconciliation",
    to: "/admin/reconciliation",
    icon: Scale,
    roles: ["ADMIN", "DEVELOPMENT_MANAGER", "COMPLIANCE_OFFICER"],
    description: "Match payments against ledger entries",
  },
  {
    label: "Payment Review",
    to: "/admin/payment-review",
    icon: Receipt,
    roles: ["ADMIN", "DEVELOPMENT_MANAGER", "PROJECT_MANAGER"],
    description: "Approve investor proof-of-payment submissions",
  },
  {
    label: "Referral Partners",
    to: "/admin/referrals",
    icon: BadgeDollarSign,
    roles: ["ADMIN", "DEVELOPMENT_MANAGER"],
    description: "Manage referral partners and commission ledger",
  },
  {
    label: "Home-Loan Applications",
    to: "/admin/home-loans",
    icon: Landmark,
    roles: ["ADMIN", "DEVELOPMENT_MANAGER"],
    description: "Process multi-bank home-loan applications and record bank offers",
  },
  {
    label: "Bulk Operations",
    to: "/admin/bulk-ops",
    icon: Users,
    roles: ["ADMIN"],
    description: "Approve or suspend multiple users at once",
  },
  {
    label: "Variations",
    to: "/admin/variations",
    icon: GitBranch,
    roles: ["DEVELOPMENT_MANAGER", "PROJECT_MANAGER", "ADMIN"],
    description: "Review and approve contractor variation orders",
  },
  {
    label: "Announcements",
    to: "/admin/announcements",
    icon: Send,
    roles: ["DEVELOPMENT_MANAGER", "ADMIN"],
    description: "Broadcast an announcement to investors and owners via in-app and email",
  },
  {
    label: "POPIA Subject Access",
    to: "/admin/popia-sar",
    icon: Database,
    roles: ["ADMIN"],
    description: "Export a user's full data record for POPIA SAR requests",
  },
  {
    label: "Document Vault",
    to: "/document-vault",
    icon: FolderOpen,
    roles: ["INVESTOR", "PROPERTY_OWNER"],
    description: "All your share certificates, receipts and legal documents",
  },
  {
    label: "SPV Management",
    to: "/spv-management",
    icon: Landmark,
    roles: ["DEVELOPMENT_MANAGER"],
    description: "Manage Special Purpose Vehicles for property ownership",
  },
  {
    label: "Acquisitions",
    to: "/acquisition-pipeline",
    icon: Gavel,
    roles: ["DEVELOPMENT_MANAGER"],
    description: "Track property acquisitions from auction to transfer",
  },
  {
    label: "My Portfolio",
    to: "/portfolio",
    icon: Wallet,
    roles: ["INVESTOR"],
    description: "View your fractional property holdings and returns",
  },
  {
    label: "Distributions & Voting",
    to: "/distributions",
    icon: BadgeDollarSign,
    roles: ["DEVELOPMENT_MANAGER", "PROJECT_MANAGER", "INVESTOR"],
    description: "Income distributions and shareholder proposals",
  },
  {
    label: "Legal Documents",
    to: "/legal-documents",
    icon: FileText,
    roles: ["DEVELOPMENT_MANAGER"],
    description: "Generate MOI, share certificates, and compliance docs",
  },
  {
    label: "Property Financials",
    to: "/property-financials",
    icon: Calculator,
    roles: ["DEVELOPMENT_MANAGER"],
    description: "Track income, expenses, and cash flow per property",
  },
  {
    label: "KYC Compliance",
    to: "/kyc-compliance",
    icon: ShieldCheck,
    roles: ["DEVELOPMENT_MANAGER", "PROJECT_MANAGER", "INVESTOR", "PROPERTY_OWNER"],
    description: "FICA document upload and verification",
  },
  {
    label: "Compliance Dashboard",
    to: "/compliance-dashboard",
    icon: Shield,
    roles: ["DEVELOPMENT_MANAGER"],
    description: "Regulatory compliance overview and audit trail",
  },
  {
    label: "FSCA Readiness",
    to: "/fsca-readiness",
    icon: Scale,
    roles: ["DEVELOPMENT_MANAGER"],
    description: "CIS/CISCA compliance checklist for FSCA submission",
  },
  {
    label: "Financial Reports",
    to: "/financial-reports",
    icon: BarChart3,
    roles: ["DEVELOPMENT_MANAGER"],
    description: "SPV income statements, balance sheets, investor statements & tax reports",
  },
  {
    label: "Share Marketplace",
    to: "/share-marketplace",
    icon: ArrowUpDown,
    roles: ["DEVELOPMENT_MANAGER", "PROJECT_MANAGER", "INVESTOR"],
    description: "Buy and sell fractional property shares",
  },
  {
    label: "My Wallet",
    to: "/wallet",
    icon: Wallet,
    roles: ["DEVELOPMENT_MANAGER", "PROJECT_MANAGER", "INVESTOR"],
    description: "Fund your wallet, settle trades instantly and withdraw proceeds",
  },
  {
    label: "Share Integrity",
    to: "/share-integrity",
    icon: ShieldCheck,
    roles: ["DEVELOPMENT_MANAGER", "PROJECT_MANAGER", "INVESTOR"],
    description: "Trace shares to their property/SPV, see valuations, and audit share conservation",
  },
  {
    label: "Share Ledger",
    to: "/share-ledger",
    icon: BookOpen,
    roles: ["DEVELOPMENT_MANAGER", "PROJECT_MANAGER", "INVESTOR"],
    description: "View your complete share transaction history",
  },
  {
    label: "My Documents",
    to: "/my-documents",
    icon: FolderOpen,
    roles: ["INVESTOR"],
    description: "Access your share certificates, tax certs, and SPV documents",
  },
  {
    label: "Tax Certificates",
    to: "/tax-certificates",
    icon: Receipt,
    roles: ["INVESTOR"],
    description: "Download your annual IT3 income summary for SARS filing",
  },
  {
    label: "Statements",
    to: "/statements",
    icon: FileBarChart,
    roles: ["INVESTOR"],
    description: "Download periodic statements of holdings, distributions and transactions",
  },
  {
    label: "Payments",
    to: "/payments",
    icon: CreditCard,
    roles: ["DEVELOPMENT_MANAGER", "PROJECT_MANAGER", "INVESTOR"],
    description: "Payment gateway, transaction history & distribution payouts",
  },
  {
    label: "Money Operations",
    to: "/money-ops",
    icon: Wallet,
    roles: ["DEVELOPMENT_MANAGER", "PROJECT_MANAGER"],
    description: "Bank files, rent roll, agent remittances, unit sales, fees and bank reconciliation",
  },
  {
    label: "Distressed Finder",
    to: "/distressed-finder",
    icon: Zap,
    roles: ["DEVELOPMENT_MANAGER", "PROJECT_MANAGER"],
    description: "AI-powered distressed property scanner for Gauteng bargains",
  },
  {
    label: "Distressed Deals",
    to: "/distressed-deals/browse",
    icon: TrendingDown,
    roles: ["INVESTOR", "DEVELOPMENT_MANAGER", "PROJECT_MANAGER"],
    hideFromAdmin: true,
    description: "Distressed Property Finder: live AI-graded auction, sheriff-sale and repossession listings",
  },
  {
    label: "Deal Tracker",
    to: "/distressed-deals/tracker",
    icon: ListChecks,
    roles: ["INVESTOR", "DEVELOPMENT_MANAGER", "PROJECT_MANAGER"],
    hideFromAdmin: true,
    description: "Track distressed deals from first look to bid, with your own max bid and notes",
  },
  {
    label: "Auction Calendar",
    to: "/distressed-deals/calendar",
    icon: CalendarDays,
    roles: ["INVESTOR", "DEVELOPMENT_MANAGER", "PROJECT_MANAGER"],
    hideFromAdmin: true,
    description: "Upcoming sheriff sales and auctions, with add-to-calendar",
  },
  {
    label: "Resale Market",
    to: "/resale-market",
    icon: Home,
    roles: ["INVESTOR", "PROPERTY_OWNER", "DEVELOPMENT_MANAGER", "PROJECT_MANAGER"],
    hideFromAdmin: true,
    description: "Browse homes listed by owners for sale to the public",
  },
  {
    label: "Deal Alerts",
    to: "/distressed-alerts",
    icon: Gavel,
    roles: ["INVESTOR", "DEVELOPMENT_MANAGER", "PROJECT_MANAGER"],
    hideFromAdmin: true,
    description: "Configure distressed-deal alerts matched to your filters",
  },
  {
    label: "Plans & Pricing",
    to: "/pricing",
    icon: Sparkles,
    hideFromAdmin: true,
    description: "Compare plans and subscribe",
  },
  {
    label: "Billing",
    to: "/billing",
    icon: CreditCard,
    roles: ["INVESTOR", "DEVELOPMENT_MANAGER", "PROJECT_MANAGER", "PROPERTY_OWNER", "CONTRACTOR"],
    hideFromAdmin: true,
    description: "Manage your subscription plan and payments",
  },
  // ─── Owner Portal ────────────────────────────────────
  {
    label: "Complaints",
    to: "/complaints",
    icon: Gavel,
    roles: ["INVESTOR", "PROPERTY_OWNER"],
    hideFromAdmin: true,
    description: "Lodge a complaint about a payment, withdrawal or distribution and track its resolution",
  },
  {
    label: "Owner Portal",
    to: "/owner-portal",
    icon: Send,
    roles: ["PROPERTY_OWNER"],
    description: "Submit and track your property sale proposals",
  },
  // ─── Property/Land-into-SPV Partnership (owner brings the asset, we develop) ──
  {
    label: "Partner My Property",
    to: "/land-partnership",
    icon: Landmark,
    roles: ["PROPERTY_OWNER"],
    description: "Contribute your property or land into a development, renovation or flip — you keep equity, we do everything",
  },
  // ─── Dev Manager: Incoming Sale Proposals ────────────
  {
    label: "Sale Proposals",
    to: "/sale-proposals",
    icon: ClipboardList,
    roles: ["DEVELOPMENT_MANAGER", "PROJECT_MANAGER"],
    description: "Review property sale submissions from owners",
  },
  // ─── Dev Manager: Property/Land partnership pipeline ──────────
  {
    label: "Property Partnerships",
    to: "/land-partnerships",
    icon: Landmark,
    roles: ["DEVELOPMENT_MANAGER", "PROJECT_MANAGER"],
    description: "Review property/land-into-SPV development, renovation & flip partnerships",
  },
];

/**
 * Quick action links for creating new properties (shown on dashboard)
 */
export const quickActionLinks: NavigationLink[] = [
  {
    label: "Add Property Flip",
    to: "/properties/new",
    icon: Plus,
    description: "Create a new property flip investment",
    roles: ["DEVELOPMENT_MANAGER", "PROJECT_MANAGER"],
  },
  {
    label: "Add Rental Property",
    to: "/properties/new",
    icon: Plus,
    description: "Create a new rental property",
    roles: ["DEVELOPMENT_MANAGER", "PROJECT_MANAGER"],
  },
  {
    label: "Add Development",
    to: "/properties/new",
    icon: Plus,
    description: "Create a new development project",
    roles: ["DEVELOPMENT_MANAGER", "PROJECT_MANAGER"],
  },
];

/**
 * Management tool links (shown on dashboard for managers and contractors)
 */
export const managementToolLinks: NavigationLink[] = [
  {
    label: "Project Management",
    to: "/project-management",
    icon: Target,
    description: "Manage milestones, track progress, review submissions, and monitor risks across all projects",
    roles: ["DEVELOPMENT_MANAGER", "PROJECT_MANAGER"],
  },
  {
    label: "Contractor Management",
    to: "/contractor-management",
    icon: HardHat,
    description: "Onboard contractors, send RFQs, issue work orders, review invoices and track progress",
    roles: ["DEVELOPMENT_MANAGER", "PROJECT_MANAGER"],
  },
  {
    label: "Contractor Portal",
    to: "/contractor-portal",
    icon: Upload,
    description: "View work orders, submit quotes, invoices, and progress reports",
    roles: ["CONTRACTOR"],
  },
  {
    label: "Admin Panel",
    to: "/admin",
    icon: Users,
    description: "Manage users, reset passwords, and assign roles",
    roles: ["DEVELOPMENT_MANAGER", "ADMIN"],
  },
];

/**
 * Filters navigation links based on user role
 *
 * @param links - Array of navigation links to filter
 * @param userRole - The user's role
 * @returns Filtered array of navigation links visible to the user
 */
export function getNavigationLinksForRole(
  links: NavigationLink[],
  userRole: UserRole | undefined
): NavigationLink[] {
  if (!userRole) return [];

  // ADMIN sees every link — admins are a superset of every operational role —
  // except client/investor-facing areas explicitly flagged hideFromAdmin.
  if (userRole === "ADMIN") return links.filter((link) => !link.hideFromAdmin);

  return links.filter((link) => {
    // If no roles specified, link is visible to all authenticated users
    if (!link.roles) return true;

    // Check if user's role is in the allowed roles
    return link.roles.includes(userRole);
  });
}

/**
 * Gets main navigation links for a specific user role
 */
export function getMainNavigation(userRole: UserRole | undefined): NavigationLink[] {
  return getNavigationLinksForRole(mainNavigationLinks, userRole);
}

/**
 * Gets quick action links for a specific user role
 */
export function getQuickActions(userRole: UserRole | undefined): NavigationLink[] {
  return getNavigationLinksForRole(quickActionLinks, userRole);
}

/**
 * Gets management tool links for a specific user role
 */
export function getManagementTools(userRole: UserRole | undefined): NavigationLink[] {
  return getNavigationLinksForRole(managementToolLinks, userRole);
}
