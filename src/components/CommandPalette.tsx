import { useEffect, useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from '@/components/ui/command';
import { PAGE_DEFS } from '@/lib/access-registry';
import { PAGE_ACCESS_REDIRECTS } from '@/lib/pageAccessRedirects';
import {
  LayoutDashboard, CreditCard, Receipt, FolderKanban, Database,
  Building2, ClipboardList, Activity, MapPin, CheckCircle, Archive,
  Link2, Calendar, Users, Shield, ShieldCheck, Award, TrendingUp,
  DollarSign, Settings, BarChart3, BookOpen, FileSignature, Phone,
  MessageSquare, Bell, FileText, Map, ScrollText, Mail, Banknote,
  ClipboardCheck, Smartphone, HelpCircle, PenTool, PhoneCall, RefreshCw,
  Search, Briefcase, CheckSquare, CalendarOff, Megaphone, Package,
  Clock, LogOut, Handshake, Wallet, Landmark, ScanLine, Siren,
  FolderOpen, CalendarCheck, UserCog, GraduationCap, PieChart,
  ListChecks, GitBranch, FileBarChart, Layers, BookMarked,
  Lock, ArrowLeftRight, Heart, ShieldAlert, Zap, PiggyBank, RotateCcw,
} from 'lucide-react';

interface PageEntry {
  title: string;
  url: string;
  icon: any;
  group: string;
  keywords?: string[];
}

const ALL_PAGES: PageEntry[] = [
  // ── Overview ──────────────────────────────────────────────────────────────
  { title: 'Dashboard', url: '/dashboard', icon: LayoutDashboard, group: 'Overview', keywords: ['home', 'main', 'stats'] },
  { title: 'Signatures', url: '/signatures', icon: FileSignature, group: 'Overview', keywords: ['sign', 'digital'] },

  // ── My Workspace ──────────────────────────────────────────────────────────
  { title: 'My Tasks', url: '/my-tasks', icon: CheckSquare, group: 'My Workspace', keywords: ['task', 'todo', 'work', 'daily'] },
  { title: 'My Team', url: '/my-team', icon: Users, group: 'My Workspace', keywords: ['team', 'direct reports'] },
  { title: 'Team Task Monitor', url: '/team-tasks', icon: ListChecks, group: 'My Workspace', keywords: ['team', 'tasks', 'monitor', 'executive'] },
  { title: 'My Payslip', url: '/hr?tab=payroll', icon: Receipt, group: 'My Workspace', keywords: ['payslip', 'salary', 'slip', 'payroll', 'my pay'] },
  { title: 'My Advances', url: '/my-advances', icon: Wallet, group: 'My Workspace', keywords: ['advance', 'loan', 'transport'] },
  { title: 'My Expenses', url: '/my-expenses', icon: Receipt, group: 'My Workspace', keywords: ['expense', 'reimburse'] },
  { title: 'Workspace Hub', url: '/workspace', icon: FolderOpen, group: 'My Workspace', keywords: ['workspace', 'hub'] },

  // ── Communication ──────────────────────────────────────────────────────────
  { title: 'Communication Hub', url: '/communication-hub', icon: MessageSquare, group: 'Communication', keywords: ['communication', 'hub', 'messaging'] },
  { title: 'Chat', url: '/communication-hub?tab=chat', icon: MessageSquare, group: 'Communication', keywords: ['message', 'talk', 'chat'] },
  { title: 'Calls', url: '/communication-hub?tab=calls', icon: Phone, group: 'Communication', keywords: ['phone', 'voice', 'video', 'calls'] },
  { title: 'Signatures', url: '/communication-hub?tab=signatures', icon: FileSignature, group: 'Communication', keywords: ['sign', 'digital', 'document'] },
  { title: 'Broadcast Center', url: '/communication-hub?tab=broadcast', icon: Megaphone, group: 'Communication', keywords: ['broadcast', 'announce', 'push'] },
  { title: 'WhatsApp Admin', url: '/communication-hub?tab=whatsapp', icon: Smartphone, group: 'Communication', keywords: ['whatsapp', 'wa', 'sms'] },
  { title: 'Notifications', url: '/notifications', icon: Bell, group: 'Communication', keywords: ['alerts', 'bell'] },
  { title: 'Notification History', url: '/notification-history', icon: ScrollText, group: 'Communication', keywords: ['history', 'past', 'log'] },
  { title: 'Call Analytics', url: '/call-analytics', icon: Phone, group: 'Communication', keywords: ['call', 'analytics', 'stats'] },

  // ── Planning & Setup ───────────────────────────────────────────────────────
  { title: 'Programme Hub', url: '/programme-hub', icon: FolderKanban, group: 'Planning & Setup', keywords: ['programme', 'planning', 'hub'] },
  { title: 'Projects', url: '/programme-hub?tab=projects', icon: FolderKanban, group: 'Planning & Setup', keywords: ['project'] },
  { title: 'Create Project', url: '/projects/create', icon: FolderKanban, group: 'Planning & Setup', keywords: ['new project', 'create'] },
  { title: 'Project Analytics', url: '/programme-hub?tab=analytics', icon: BarChart3, group: 'Planning & Setup', keywords: ['project', 'analytics', 'cross'] },
  { title: 'Portfolio Dashboard', url: '/programme-hub?tab=portfolio', icon: LayoutDashboard, group: 'Planning & Setup', keywords: ['portfolio', 'director', 'overview'] },
  { title: 'MMP Management', url: '/programme-hub?tab=mmp', icon: Database, group: 'Planning & Setup', keywords: ['monthly monitoring', 'plan'] },
  { title: 'MMP Upload', url: '/mmp/upload', icon: Database, group: 'Planning & Setup', keywords: ['upload', 'csv'] },
  { title: 'Hub Operations', url: '/programme-hub?tab=hub-ops', icon: Building2, group: 'Planning & Setup', keywords: ['hub', 'operations'] },
  { title: 'Hub Management', url: '/hub-management', icon: Building2, group: 'Planning & Setup', keywords: ['hub', 'management'] },
  { title: 'Tracker Preparation', url: '/programme-hub?tab=tracker-prep', icon: BarChart3, group: 'Planning & Setup', keywords: ['tracker', 'preparation', 'plan'] },
  { title: 'Monitoring Plan', url: '/monitoring-plan', icon: ClipboardList, group: 'Planning & Setup', keywords: ['monitor'] },
  { title: 'Surveys', url: '/surveys', icon: ClipboardList, group: 'Planning & Setup', keywords: ['survey', 'questionnaire', 'form'] },

  // ── Field Operations ───────────────────────────────────────────────────────
  { title: 'Create Site Visit', url: '/site-visits/create', icon: ClipboardList, group: 'Field Operations', keywords: ['new visit'] },
  { title: 'Field Team', url: '/field-team', icon: Activity, group: 'Field Operations', keywords: ['team', 'map'] },
  // ── Verification ───────────────────────────────────────────────────────────
  { title: 'Site Verification', url: '/coordinator/sites', icon: CheckCircle, group: 'Verification', keywords: ['verify', 'coordinator'] },
  { title: 'Coordinator Dashboard', url: '/coordinator-dashboard', icon: CheckCircle, group: 'Verification', keywords: ['coordinator'] },
  { title: 'Archive', url: '/archive', icon: Archive, group: 'Verification', keywords: ['old', 'history'] },

  // ── Data & Reports ─────────────────────────────────────────────────────────
  { title: 'Data Visibility', url: '/data-visibility', icon: Link2, group: 'Data & Reports', keywords: ['data'] },
  { title: 'Reports', url: '/reports', icon: BarChart3, group: 'Data & Reports', keywords: ['report', 'analytics'] },
  { title: 'Calendar', url: '/calendar', icon: Calendar, group: 'Data & Reports', keywords: ['date', 'schedule'] },
  { title: 'Tracker Preparation', url: '/tracker-preparation-plan', icon: BarChart3, group: 'Data & Reports', keywords: ['tracker'] },
  { title: 'Documents', url: '/documents', icon: FileText, group: 'Data & Reports', keywords: ['file', 'doc'] },
  { title: 'Advanced Map', url: '/advanced-map', icon: Map, group: 'Data & Reports', keywords: ['map', 'geo', 'location'] },
  { title: 'Data Export Center', url: '/data-export-center', icon: FileText, group: 'Data & Reports', keywords: ['export', 'download', 'excel', 'csv'] },
  { title: 'Questionnaire Analytics', url: '/questionnaire-analytics', icon: PieChart, group: 'Data & Reports', keywords: ['survey', 'questionnaire', 'analytics'] },

  // ── My Money ───────────────────────────────────────────────────────────────
  { title: 'My Wallet', url: '/wallet', icon: CreditCard, group: 'My Money', keywords: ['wallet', 'balance', 'money'] },
  { title: 'Cost Submission', url: '/cost-submission', icon: Receipt, group: 'My Money', keywords: ['expense', 'cost', 'submit'] },
  { title: 'Cost Submission Reports', url: '/cost-submission/reports', icon: Receipt, group: 'My Money', keywords: ['expense report'] },
  { title: 'Budget Requests', url: '/budget-requests', icon: ClipboardList, group: 'My Money', keywords: ['obr', 'operational', 'budget', 'request', 'spend', 'plan', 'forward'] },

  // ── Approvals ──────────────────────────────────────────────────────────────
  { title: 'Tier 1 Approvals', url: '/supervisor-approvals', icon: ClipboardCheck, group: 'Approvals', keywords: ['approve', 'supervisor'] },
  { title: 'Tier 2 Approvals', url: '/withdrawal-approval', icon: ClipboardCheck, group: 'Approvals', keywords: ['approve', 'withdrawal'] },
  { title: 'Down-Payment Approval', url: '/down-payment-approval', icon: DollarSign, group: 'Approvals', keywords: ['advance', 'payment'] },
  { title: 'Finance Processing', url: '/finance-approval', icon: Banknote, group: 'Approvals', keywords: ['finance', 'process'] },
  { title: 'Approval Dashboard', url: '/approval-dashboard', icon: ClipboardCheck, group: 'Approvals', keywords: ['approve', 'overview'] },

  // ── HR & People ────────────────────────────────────────────────────────────
  { title: 'Employees', url: '/employees', icon: Users, group: 'HR & People', keywords: ['employee', 'staff', 'people', 'workforce', 'hr', 'human resources'] },
  { title: 'HR Hub', url: '/hr', icon: UserCog, group: 'HR & People', keywords: ['hr', 'human resources', 'admin', 'hub'] },
  { title: 'Payroll Admin', url: '/payroll', icon: Banknote, group: 'HR & People', keywords: ['payroll', 'salary', 'admin', 'pay', 'run payroll'] },
  { title: 'Leave Requests', url: '/leave', icon: CalendarOff, group: 'HR & People', keywords: ['leave', 'vacation', 'absence', 'time off'] },
  { title: 'Performance Reviews', url: '/performance-reviews', icon: Award, group: 'HR & People', keywords: ['performance', 'review', 'appraisal'] },
  { title: 'Salary Increments', url: '/salary-increments', icon: TrendingUp, group: 'HR & People', keywords: ['salary', 'increment', 'raise', 'increase'] },
  { title: 'Training & Certifications', url: '/training-certifications', icon: GraduationCap, group: 'HR & People', keywords: ['training', 'certification', 'course', 'learning'] },
  { title: 'Positions & Vacancies', url: '/positions', icon: Briefcase, group: 'HR & People', keywords: ['position', 'vacancy', 'job', 'recruitment', 'hiring'] },
  { title: 'Recruitment / ATS', url: '/recruitment', icon: Briefcase, group: 'HR & People', keywords: ['recruitment', 'ats', 'candidate', 'hiring', 'job posting', 'interview'] },
  { title: 'Disciplinary & Grievance', url: '/disciplinary-tracking', icon: UserCog, group: 'HR & People', keywords: ['disciplinary', 'grievance', 'incident', 'warning', 'case'] },
  { title: 'Org Chart', url: '/org-chart', icon: FolderOpen, group: 'HR & People', keywords: ['org chart', 'organization', 'hierarchy', 'reports to', 'structure'] },
  { title: 'Benefits Administration', url: '/benefits-administration', icon: PieChart, group: 'HR & People', keywords: ['benefits', 'insurance', 'pension', 'health', 'enrollment'] },
  { title: 'Headcount Planning', url: '/headcount-planning', icon: CalendarCheck, group: 'HR & People', keywords: ['headcount', 'planning', 'forecast', 'staffing budget'] },
  { title: 'Attendance', url: '/attendance', icon: Clock, group: 'HR & People', keywords: ['attendance', 'timekeeping', 'clock'] },
  { title: 'Offboarding', url: '/offboarding', icon: LogOut, group: 'HR & People', keywords: ['offboard', 'exit', 'resign', 'terminate'] },
  { title: 'Salary & Retainer Report', url: '/salary-retainer-report', icon: FileBarChart, group: 'HR & People', keywords: ['salary', 'retainer', 'report', 'payroll'] },

  // ── Financial Management ───────────────────────────────────────────────────
  { title: 'Finance Hub', url: '/finance-hub', icon: LayoutDashboard, group: 'Financial Management', keywords: ['finance', 'hub', 'overview'] },
  { title: 'Budget', url: '/budget', icon: DollarSign, group: 'Financial Management', keywords: ['budget', 'money'] },
  { title: 'Wallets Admin', url: '/admin/wallets', icon: CreditCard, group: 'Financial Management', keywords: ['wallet', 'admin'] },
  { title: 'Financial Operations', url: '/financial-operations', icon: TrendingUp, group: 'Financial Management', keywords: ['finance', 'ops'] },
  { title: 'Retainer Management', url: '/retainer-management', icon: Banknote, group: 'Financial Management', keywords: ['retainer', 'payment'] },
  { title: 'Reconciliation Dashboard', url: '/reconciliation-dashboard', icon: ClipboardCheck, group: 'Financial Management', keywords: ['reconcile'] },
  { title: 'Subscriptions', url: '/finance-hub?tab=subscriptions', icon: Layers, group: 'Financial Management', keywords: ['subscription', 'plan', 'billing', 'renewal'] },

  // ── Financial Reports ──────────────────────────────────────────────────────
  { title: 'Wallet Reports', url: '/wallet-reports', icon: BarChart3, group: 'Financial Reports', keywords: ['wallet', 'report'] },
  { title: 'Transport Advance Report', url: '/advance-requests-report', icon: BarChart3, group: 'Financial Reports', keywords: ['advance', 'transport'] },
  { title: 'Cost Predictions', url: '/cost-predictions', icon: TrendingUp, group: 'Financial Reports', keywords: ['predict', 'forecast'] },
  { title: 'Exchange Rates', url: '/exchange-rates', icon: DollarSign, group: 'Financial Reports', keywords: ['currency', 'rate', 'usd', 'sdg'] },
  { title: 'Down-Payment Advance Report', url: '/down-payment-advance-report', icon: FileBarChart, group: 'Financial Reports', keywords: ['down payment', 'advance', 'report'] },
  { title: 'Month-End Summary', url: '/month-end-summary', icon: CalendarCheck, group: 'Financial Reports', keywords: ['month end', 'close', 'summary'] },
  { title: 'Duplicate Payments Report', url: '/finance-hub?tab=duplicate-payments', icon: FileBarChart, group: 'Financial Reports', keywords: ['duplicate', 'payment', 'report', 'double'] },
  { title: 'Enumerator Fees Report', url: '/finance-hub?tab=enumerator-fees', icon: Receipt, group: 'Financial Reports', keywords: ['enumerator', 'fees', 'report', 'mmp', 'field'] },

  // ── Accounting ─────────────────────────────────────────────────────────────
  { title: 'Accounting Hub', url: '/accounting', icon: LayoutDashboard, group: 'Accounting', keywords: ['accounting', 'hub', 'overview', 'modules'] },
  { title: 'Finance Dashboard', url: '/accounting/finance-dashboard', icon: LayoutDashboard, group: 'Accounting', keywords: ['finance', 'dashboard', 'accounting'] },
  { title: 'Chart of Accounts', url: '/accounting/coa', icon: Layers, group: 'Accounting', keywords: ['coa', 'chart', 'accounts'] },
  { title: 'Journal Entries', url: '/accounting/journals', icon: BookMarked, group: 'Accounting', keywords: ['journal', 'entries', 'gl', 'posting'] },
  { title: 'Trial Balance', url: '/accounting/trial-balance', icon: TrendingUp, group: 'Accounting', keywords: ['trial', 'balance'] },
  { title: 'General Ledger', url: '/accounting/ledger', icon: BookOpen, group: 'Accounting', keywords: ['ledger', 'gl', 'general'] },
  { title: 'Financial Statements', url: '/accounting/reports', icon: FileText, group: 'Accounting', keywords: ['financial', 'statement', 'income', 'balance sheet'] },
  { title: 'Bank Reconciliation', url: '/accounting/bank-recon', icon: Landmark, group: 'Accounting', keywords: ['bank', 'reconciliation', 'recon'] },
  { title: 'Budget vs. Actual', url: '/accounting/budget-variance', icon: BarChart3, group: 'Accounting', keywords: ['budget', 'actual', 'variance'] },
  { title: 'Vendors', url: '/accounting/vendors', icon: Building2, group: 'Accounting', keywords: ['vendor', 'supplier', 'payable'] },
  { title: 'AP Aging Report', url: '/accounting/ap-aging', icon: FileBarChart, group: 'Accounting', keywords: ['ap', 'aging', 'payable'] },
  { title: 'Cash Flow Statement', url: '/accounting/cash-flow', icon: TrendingUp, group: 'Accounting', keywords: ['cash', 'flow'] },
  { title: 'Fixed Assets', url: '/accounting/fixed-assets', icon: Package, group: 'Accounting', keywords: ['fixed', 'assets', 'depreciation'] },
  { title: 'Purchase Orders', url: '/accounting/purchase-orders', icon: ClipboardList, group: 'Accounting', keywords: ['purchase', 'order', 'po', 'procurement'] },
  { title: 'GL Bridge Engine', url: '/accounting/gl-bridge', icon: GitBranch, group: 'Accounting', keywords: ['gl', 'bridge', 'engine', 'posting'] },
  { title: 'Fiscal Years & Periods', url: '/accounting/fiscal-years', icon: Calendar, group: 'Accounting', keywords: ['fiscal', 'year', 'period'] },
  { title: 'Fund Registry', url: '/accounting/funds', icon: DollarSign, group: 'Accounting', keywords: ['fund', 'registry', 'donor'] },
  { title: 'Purchase Requisitions', url: '/accounting/purchase-requisitions', icon: ClipboardList, group: 'Accounting', keywords: ['pr', 'purchase', 'requisition', 'request'] },
  { title: 'Goods Receipt Notes', url: '/accounting/grn', icon: Package, group: 'Accounting', keywords: ['grn', 'goods', 'receipt', 'delivery'] },
  { title: 'AP Invoices', url: '/accounting/ap-invoices', icon: FileText, group: 'Accounting', keywords: ['ap', 'invoice', 'payable', 'bill'] },
  { title: 'Cheque Register', url: '/accounting/cheque-register', icon: CreditCard, group: 'Accounting', keywords: ['cheque', 'check', 'register', 'payment'] },
  { title: 'Period Close', url: '/accounting/period-close', icon: Lock, group: 'Accounting', keywords: ['period', 'close', 'fiscal', 'month end'] },
  { title: 'Tax Management', url: '/accounting/tax', icon: Receipt, group: 'Accounting', keywords: ['tax', 'vat', 'withholding'] },
  { title: 'Multi-Currency', url: '/accounting/multi-currency', icon: ArrowLeftRight, group: 'Accounting', keywords: ['currency', 'exchange', 'forex', 'rate'] },
  { title: 'Budget Encumbrance', url: '/accounting/budget-encumbrance', icon: Wallet, group: 'Accounting', keywords: ['budget', 'encumbrance', 'commitment', 'reserve'] },
  { title: 'Donor Fund Reports', url: '/accounting/donor-reports', icon: Heart, group: 'Accounting', keywords: ['donor', 'fund', 'report', 'grant'] },
  { title: 'Segregation of Duties', url: '/accounting/sod', icon: ShieldAlert, group: 'Accounting', keywords: ['sod', 'segregation', 'duties', 'compliance'] },
  { title: 'AML & Compliance', url: '/accounting/aml', icon: Shield, group: 'Accounting', keywords: ['aml', 'compliance', 'anti-money', 'laundering', 'risk'] },
  { title: 'Cash Flow Forecast', url: '/accounting/cash-flow-forecast', icon: TrendingUp, group: 'Accounting', keywords: ['cash', 'flow', 'forecast', 'projection'] },
  { title: 'Grant Tracking', url: '/accounting/grants', icon: Award, group: 'Accounting', keywords: ['grant', 'tracking', 'milestone', 'donor'] },
  { title: 'Cost Allocation', url: '/accounting/cost-allocation', icon: Zap, group: 'Accounting', keywords: ['cost', 'allocation', 'apportionment', 'overhead'] },
  { title: 'Depreciation Run', url: '/accounting/depreciation-run', icon: RotateCcw, group: 'Accounting', keywords: ['depreciation', 'asset', 'amortisation', 'run'] },
  { title: 'Financial Consolidation', url: '/accounting/consolidation', icon: Building2, group: 'Accounting', keywords: ['consolidation', 'multi-entity', 'country', 'elimination'] },
  { title: 'Budget Planning', url: '/accounting/budget-planning', icon: PiggyBank, group: 'Accounting', keywords: ['budget', 'planning', 'approval', 'annual'] },
  { title: 'GL Bridge Audit', url: '/accounting/gl-audit', icon: Activity, group: 'Accounting', keywords: ['gl', 'bridge', 'audit', 'log', 'coverage'] },
  { title: 'Accounting Search', url: '/accounting/search', icon: Search, group: 'Accounting', keywords: ['search', 'find', 'accounting', 'journal', 'invoice'] },
  { title: 'Accounting Settings', url: '/accounting/settings', icon: Settings, group: 'Accounting', keywords: ['accounting', 'settings', 'config'] },
  { title: 'Annual Budget', url: '/accounting/annual-budget', icon: PiggyBank, group: 'Accounting', keywords: ['annual', 'budget', 'yearly', 'plan'] },
  { title: 'Bank Statement Import', url: '/accounting/bank-statement-import', icon: Landmark, group: 'Accounting', keywords: ['bank', 'statement', 'import', 'upload', 'csv'] },
  { title: 'Intercompany', url: '/accounting/intercompany', icon: ArrowLeftRight, group: 'Accounting', keywords: ['intercompany', 'entity', 'elimination', 'consolidation'] },
  { title: 'Finance Audit Trail', url: '/accounting/finance-audit-trail', icon: ScrollText, group: 'Accounting', keywords: ['finance', 'audit', 'trail', 'log', 'history'] },
  { title: 'Analytic Plans', url: '/accounting/analytic-plans', icon: BarChart3, group: 'Accounting', keywords: ['analytic', 'plan', 'cost center', 'dimension', 'allocation'] },

  // ── CRM ────────────────────────────────────────────────────────────────────
  { title: 'CRM', url: '/crm', icon: Handshake, group: 'CRM', keywords: ['crm', 'partner', 'donor', 'relationship', 'hub'] },
  { title: 'CRM Dashboard', url: '/crm?tab=dashboard', icon: Handshake, group: 'CRM', keywords: ['crm', 'overview', 'dashboard'] },
  { title: 'Partners & Donors', url: '/crm?tab=partners', icon: Building2, group: 'CRM', keywords: ['partner', 'donor', 'organisation'] },
  { title: 'Contacts', url: '/crm?tab=contacts', icon: Users, group: 'CRM', keywords: ['contact', 'person'] },
  { title: 'Engagements', url: '/crm?tab=engagements', icon: MessageSquare, group: 'CRM', keywords: ['engagement', 'meeting', 'activity'] },
  { title: 'Pipeline', url: '/crm?tab=pipeline', icon: TrendingUp, group: 'CRM', keywords: ['pipeline', 'opportunity', 'deal'] },
  { title: 'BD Pipeline', url: '/bd-pipeline', icon: Handshake, group: 'CRM', keywords: ['bd', 'bid', 'tender', 'proposal', 'eoi', 'rfp'] },
  { title: 'BD Register', url: '/bd-pipeline?tab=register', icon: ClipboardList, group: 'CRM', keywords: ['bd', 'bid', 'tender', 'register'] },
  { title: 'BD Selected Projects', url: '/bd-pipeline?tab=selected', icon: ListChecks, group: 'CRM', keywords: ['bd', 'progress', 'go'] },
  { title: 'BD Key Experts', url: '/bd-pipeline?tab=experts', icon: Users, group: 'CRM', keywords: ['bd', 'expert', 'cv', 'consultant'] },
  { title: 'ODK Dashboard', url: '/odk-dashboard', icon: Map, group: 'Data & Reports', keywords: ['odk', 'field team', 'submissions', 'coverage'] },

  // ── Administration ─────────────────────────────────────────────────────────
  { title: 'User Management', url: '/users', icon: Users, group: 'Administration', keywords: ['user', 'team', 'people'] },
  { title: 'Role Management', url: '/role-management', icon: Shield, group: 'Administration', keywords: ['role', 'permission'] },
  { title: 'Departments', url: '/departments', icon: Building2, group: 'Administration', keywords: ['department', 'unit', 'division'] },
  { title: 'Classifications', url: '/classifications', icon: Award, group: 'Administration', keywords: ['class', 'grade'] },
  { title: 'Classification Fees', url: '/classification-fees', icon: DollarSign, group: 'Administration', keywords: ['fee', 'rate'] },
  { title: 'Settings', url: '/settings', icon: Settings, group: 'Administration', keywords: ['config', 'preferences'] },
  { title: 'Access Management', url: '/role-management', icon: ShieldCheck, group: 'Administration', keywords: ['access', 'permission', 'roles', 'baselines'] },
  { title: 'Role Perspective Viewer', url: '/role-perspective', icon: ShieldCheck, group: 'Administration', keywords: ['simulate', 'perspective'] },
  { title: 'Task Admin', url: '/task-admin', icon: CheckSquare, group: 'Administration', keywords: ['task', 'admin', 'template'] },
  { title: 'Staff Directory', url: '/admin/staff-profiles', icon: Users, group: 'Administration', keywords: ['staff', 'profiles', 'directory', 'team', 'bank', 'account'] },
  { title: 'Audit & Compliance', url: '/audit-compliance', icon: Shield, group: 'Administration', keywords: ['audit', 'compliance'] },
  { title: 'Notification Analytics', url: '/notification-analytics', icon: BarChart3, group: 'Administration', keywords: ['notification', 'analytics'] },
  { title: 'Transaction Scanner', url: '/admin/transaction-scanner', icon: ScanLine, group: 'Administration', keywords: ['transaction', 'scanner', 'ocr', 'receipt'] },

  // ── Help & Support ─────────────────────────────────────────────────────────
  { title: 'Documentation', url: '/documentation', icon: BookOpen, group: 'Help & Support', keywords: ['help', 'guide', 'manual'] },
  { title: 'Mobile User Manual', url: '/mobile-documentation', icon: Smartphone, group: 'Help & Support', keywords: ['mobile', 'guide'] },
  { title: 'Support Contacts', url: '/support-contacts', icon: Phone, group: 'Help & Support', keywords: ['contact', 'help'] },

  // ── Super Admin ────────────────────────────────────────────────────────────
  { title: 'Super Admin Management', url: '/super-admin-management', icon: ShieldCheck, group: 'Super Admin', keywords: ['admin'] },
  { title: 'Data Management', url: '/super-admin-data', icon: Database, group: 'Super Admin', keywords: ['data'] },
  { title: 'Audit Logs', url: '/audit-logs', icon: ScrollText, group: 'Super Admin', keywords: ['audit', 'log'] },
  { title: 'Email Tracking', url: '/email-tracking', icon: Mail, group: 'Super Admin', keywords: ['email'] },
  { title: 'Email Management', url: '/email-management', icon: Mail, group: 'Super Admin', keywords: ['email'] },
  { title: 'Mobile Support Tickets', url: '/mobile-support-tickets', icon: Smartphone, group: 'Super Admin', keywords: ['ticket'] },
  { title: 'Mobile Help Articles', url: '/mobile-help-articles', icon: HelpCircle, group: 'Super Admin', keywords: ['article'] },
  { title: 'Mobile Signatures', url: '/mobile-signatures', icon: PenTool, group: 'Super Admin', keywords: ['sign'] },
  { title: 'Mobile Call Scheduling', url: '/mobile-call-scheduling', icon: PhoneCall, group: 'Super Admin', keywords: ['call'] },
  { title: 'Mobile Document Sync', url: '/mobile-document-sync', icon: RefreshCw, group: 'Super Admin', keywords: ['sync'] },
];

// Any registered page not listed above still appears, so new pages are never missed
const listed = new Set(ALL_PAGES.map(p => p.url));
export const SEARCH_PAGES: PageEntry[] = [
  ...ALL_PAGES,
  ...PAGE_DEFS.filter(p => {
    const target = PAGE_ACCESS_REDIRECTS.find(r => r.fromPath === p.path)?.toPath ?? p.path;
    if (listed.has(p.path) || listed.has(target)) return false;
    listed.add(p.path);
    return true;
  }).map(p => ({ title: p.label, url: p.path, icon: p.icon, group: p.group })),
];

export function CommandPalette() {
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === '/' && !isInputFocused()) {
        e.preventDefault();
        setOpen(true);
      }
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        setOpen(true);
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, []);

  const grouped = useMemo(() => {
    const map: Record<string, PageEntry[]> = {};
    SEARCH_PAGES.forEach((page) => {
      if (!map[page.group]) map[page.group] = [];
      map[page.group].push(page);
    });
    return map;
  }, []);

  const handleSelect = (url: string) => {
    setOpen(false);
    navigate(url);
  };

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className="flex h-8 w-full items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-[13px] text-slate-400 shadow-[0_1px_2px_rgb(15_23_42/0.06)] transition-colors hover:border-slate-300 hover:text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-500 dark:hover:border-slate-600 dark:hover:text-slate-300"
        data-testid="button-command-palette"
      >
        <Search className="h-3.5 w-3.5 shrink-0" />
        <span className="hidden flex-1 text-left sm:inline">Search</span>
        <kbd className="hidden h-5 items-center rounded border border-slate-200 bg-slate-50 px-1.5 font-mono text-[10px] text-slate-400 md:inline-flex dark:border-slate-700 dark:bg-slate-800 dark:text-slate-500">
          /
        </kbd>
      </button>

      <CommandDialog open={open} onOpenChange={setOpen}>
        <CommandInput placeholder="Type a page name or / to search..." data-testid="input-command-search" />
        <CommandList>
          <CommandEmpty>No pages found.</CommandEmpty>
          {Object.entries(grouped).map(([group, pages], idx) => (
            <span key={group}>
              {idx > 0 && <CommandSeparator />}
              <CommandGroup heading={group}>
                {pages.map((page) => (
                  <CommandItem
                    key={page.url}
                    value={`${page.title} ${page.url} ${(page.keywords || []).join(' ')}`}
                    onSelect={() => handleSelect(page.url)}
                    className="cursor-pointer"
                    data-testid={`command-item-${page.url.replace(/\//g, '-').slice(1)}`}
                  >
                    <page.icon className="mr-2 h-4 w-4 text-muted-foreground" />
                    <span>{page.title}</span>
                    <span className="ml-auto text-xs text-muted-foreground font-mono">{page.url}</span>
                  </CommandItem>
                ))}
              </CommandGroup>
            </span>
          ))}
        </CommandList>
      </CommandDialog>
    </>
  );
}

function isInputFocused(): boolean {
  const el = document.activeElement;
  if (!el) return false;
  const tag = el.tagName.toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select') return true;
  if ((el as HTMLElement).isContentEditable) return true;
  return false;
}
