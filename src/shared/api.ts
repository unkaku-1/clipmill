import type { BaselineParams, DataQuality, StatsSummary } from "./stats";

export type Role = "admin" | "user";
export type AuthSource = "local" | "ldap";

export interface AuthUser {
  id: number;
  username: string;
  displayName: string;
  email: string;
  department: string;
  title: string;
  role: Role;
  authSource: AuthSource;
  /** Stable, lower-cased key used to name the per-user IndexedDB database. */
  storageKey: string;
  /** True until the seeded admin password is changed. */
  usingDefaultPassword: boolean;
}

export interface AuthConfig {
  ldapEnabled: boolean;
  version: string;
}

export interface LoginResult {
  user: AuthUser;
}

export interface ActivityStartResult {
  sessionId: string;
  activeMs: number;
}

export interface ActivityBeatResult {
  activeMs: number;
}

export interface ProductionReport {
  projectId: string;
  projectName: string;
  outputSeconds: number;
  clipCount: number;
  imageCount: number;
  videoClipCount: number;
  subtitleCueCount: number;
  resolution: "1080p" | "4k";
  codec: string;
  exportMs: number;
  bytes: number;
}

export interface ProductionResult {
  productionId: string;
  baselineMinutes: number;
  actualMinutes: number;
  savedMinutes: number;
  quality: DataQuality;
  exportCount: number;
}

export interface MonthlyPoint {
  month: string;
  productions: number;
  baselineMinutes: number;
  actualMinutes: number;
  savedMinutes: number;
}

export interface ProductionRow {
  id: string;
  userId: number;
  username: string;
  displayName: string;
  department: string;
  projectId: string;
  projectName: string;
  firstExportAt: number;
  lastExportAt: number;
  exportCount: number;
  outputSeconds: number;
  clipCount: number;
  imageCount: number;
  videoClipCount: number;
  subtitleCueCount: number;
  resolution: string;
  codec: string;
  totalExportMs: number;
  bytes: number;
  activeMs: number;
  baselineMinutes: number;
  manualEstimateMinutes: number | null;
  excluded: boolean;
  quality: DataQuality;
  actualMinutes: number;
  savedMinutes: number;
  savingRate: number | null;
  speedup: number | null;
}

export interface RangeInfo {
  from: number;
  to: number;
}

export interface MyStatsResult {
  range: RangeInfo;
  summary: StatsSummary;
  monthly: MonthlyPoint[];
  productions: ProductionRow[];
  params: BaselineParams;
}

export interface DepartmentStats {
  department: string;
  users: number;
  productions: number;
  baselineMinutes: number;
  actualMinutes: number;
  savedMinutes: number;
}

export interface UserStatsRow {
  id: number;
  username: string;
  displayName: string;
  department: string;
  role: Role;
  authSource: AuthSource;
  isActive: boolean;
  lastLoginAt: number | null;
  productions: number;
  baselineMinutes: number;
  actualMinutes: number;
  savedMinutes: number;
}

export interface AdminOverviewResult {
  range: RangeInfo;
  summary: StatsSummary;
  monthly: MonthlyPoint[];
  departments: DepartmentStats[];
  topUsers: UserStatsRow[];
  params: BaselineParams;
}

export interface ProductionListResult {
  rows: ProductionRow[];
  total: number;
  page: number;
  pageSize: number;
}

export interface LdapSettings {
  enabled: boolean;
  url: string;
  bindDn: string;
  baseDn: string;
  userFilter: string;
  displayNameAttr: string;
  departmentAttr: string;
  emailAttr: string;
  titleAttr: string;
  tlsRejectUnauthorized: boolean;
  adminGroup: string;
  hasBindPassword: boolean;
}

export interface AppSettings {
  ldap: LdapSettings;
  baseline: BaselineParams;
}

export interface LdapTestStage {
  stage: "config" | "adminBind" | "search" | "userBind" | "done";
  ok: boolean;
  message: string;
  detail?: string;
}

export interface LdapTestResult {
  ok: boolean;
  stages: LdapTestStage[];
}

export interface AdminUserRow {
  id: number;
  username: string;
  displayName: string;
  email: string;
  department: string;
  title: string;
  role: Role;
  authSource: AuthSource;
  isActive: boolean;
  createdAt: number;
  lastLoginAt: number | null;
  usingDefaultPassword: boolean;
}

export interface AdminUsersResult {
  users: AdminUserRow[];
  stats: UserStatsRow[];
}

export interface ServerError {
  error: {
    code: string;
    message: string;
  };
}

export interface CreateLocalUserInput {
  username: string;
  password: string;
  displayName?: string;
  department?: string;
  role?: Role;
}

export interface UpdateUserInput {
  role?: Role;
  isActive?: boolean;
}

export interface UpdateProductionInput {
  excluded?: boolean;
  manualEstimateMinutes?: number | null;
}