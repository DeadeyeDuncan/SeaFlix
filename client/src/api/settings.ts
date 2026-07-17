import api from './client';

export interface AppSettings {
  mediaRoot: string;
  tmdb: { apiKey: string };
  openSubtitles: { apiKey: string; username: string; password: string };
  server: { port: number };
}

export async function fetchSettings(): Promise<AppSettings> {
  const { data } = await api.get<AppSettings>('/settings');
  return data;
}

export async function updateSettings(
  settings: Partial<AppSettings>,
): Promise<AppSettings> {
  const { data } = await api.patch<{ success: boolean; settings: AppSettings }>(
    '/settings',
    settings,
  );
  return data.settings;
}

export async function checkSetupComplete(): Promise<boolean> {
  const { data } = await api.get<{ complete: boolean }>('/settings/setup-complete');
  return data.complete;
}
