// Which parts of the portal are switched on. Off means hidden everywhere (navigation, home, pages, client forms, emails)
// while the code and data stay in place. To bring one back, set it to true. Nothing here is per-client.
export const FEATURES: Record<string, boolean> = {
  review: false, // Review: files, comments and approvals
  projects: false, // Project dashboard
  reports: false, // Reports (Google Analytics, YouTube, Vista Social)
  onboarding: false, // Client onboarding steps (profile, brand, approvers)
  homeExtras: false, // The rest of the home page (Needs your attention, pick up, team, reports). Off: only studio bookings show.
};

export const featureOn = (key: string): boolean => FEATURES[key] !== false;
