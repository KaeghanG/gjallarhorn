// Shared formatters for playtime/session duration, so pages showing it don't each reimplement it slightly differently.
export const fmtMinutes = (m) => (m == null ? '—' : m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`);
