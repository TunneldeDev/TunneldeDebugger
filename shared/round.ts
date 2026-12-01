export interface RoundSummary {
  dataDirectory: string;
  records: number;
  trashed: number;
  screenshots: number;
  runs: number;
  exports: number;
  archives: string[];
}

export interface RoundResetResult {
  archivedTo?: string;
  summary: RoundSummary;
}
