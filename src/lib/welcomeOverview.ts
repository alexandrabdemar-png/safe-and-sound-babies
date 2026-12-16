export function shouldShowWelcomeOverview(
  ready: boolean,
  profile: { intro_seen_at: string | null } | null | undefined,
  dismissed: boolean,
): boolean {
  return ready && !!profile && profile.intro_seen_at === null && !dismissed;
}