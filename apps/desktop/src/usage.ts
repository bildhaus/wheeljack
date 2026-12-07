import type * as Wire from "./generated/core";

export type UsageAmounts = Wire.UsageAmounts;

export type UsageBreakdown = Wire.UsageBreakdown;

export type UsageDailyPoint = Wire.UsageDailyPoint;

export type UsageSessionRow = Wire.UsageSessionRow;

export type UsagePendingProfile = Wire.UsagePendingProfile;

export type UsageCoverage = Wire.UsageCoverage;

export type UsageFilterOption = Wire.UsageFilterOption;

export type UsageFilterOptions = Wire.UsageFilterOptions;

export type UsageDashboard = Wire.UsageDashboard;

export interface UsageFilters {
  from?: string;
  to?: string;
  projectId?: string;
  adapterId?: string;
  providerId?: string;
  modelId?: string;
  sessionCursor?: string;
  sessionLimit?: number;
}

export interface UsageBillingOverride {
  adapterId: string;
  providerId: string;
  billingKind: "api" | "subscription";
}

export type UsageRange = "today" | "7d" | "30d" | "all";
