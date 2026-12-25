import crypto from "node:crypto";

const API = "https://api.spotify.com/v1";

export function authUrl(state) {
  const scopes = [
    "playlist-read-private",
    "playlist-read-collaborative",
    "playlist-modify-private",
    "playlist-modify-public",
    "streaming",
    "user-read-email",
    "user-read-private",
    "user-read-playback-state",
    "user-modify-playback-state"
  ].join(" ");

  const params = new URLSearchParams({
    response_type: "code",
    client_id: process.env.SPOTIFY_CLIENT_ID,
    scope: scopes,
    redirect_uri: process.env.SPOTIFY_REDIRECT_URI,
    state
  });
  return `https://accounts.spotify.com/authorize?${params}`;
}

export async function exchangeCode(code) {
  const basic = Buffer.from(
    `${process.env.SPOTIFY_CLIENT_ID}:${process.env.SPOTIFY_CLIENT_SECRET}`
  ).toString("base64");

  const response = await fetch("https://accounts.spotify.com/api/token", {
    method: "POST",
    headers: {
      Authorization: `Basic ${basic}`,
      "Content-Type": "application/x-www-form-urlencoded"
    },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: process.env.SPOTIFY_REDIRECT_URI
    })
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error_description || data.error || "Spotify token exchange failed");
  return { ...data, expires_at: Date.now() + data.expires_in * 1000 };
}

export async function refreshToken(refresh_token) {
  const basic = Buffer.from(
    `${process.env.SPOTIFY_CLIENT_ID}:${process.env.SPOTIFY_CLIENT_SECRET}`
  ).toString("base64");
  const response = await fetch("https://accounts.spotify.com/api/token", {
    method: "POST",
    headers: {
      Authorization: `Basic ${basic}`,
      "Content-Type": "application/x-www-form-urlencoded"
    },
    body: new URLSearchParams({ grant_type: "refresh_token", refresh_token })
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error_description || data.error || "Spotify token refresh failed");
  return {
    ...data,
    refresh_token: data.refresh_token || refresh_token,
    expires_at: Date.now() + data.expires_in * 1000
  };
}

export async function spotifyFetch(session, endpoint, options = {}) {
  if (!session.spotify) throw new Error("Not connected to Spotify.");
  if (session.spotify.expires_at < Date.now() + 60_000) {
    session.spotify = await refreshToken(session.spotify.refresh_token);
  }
  const response = await fetch(`${API}${endpoint}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${session.spotify.access_token}`,
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...options.headers
    }
  });
  if (response.status === 204) return null;
  const text = await response.text();
  const data = text ? JSON.parse(text) : null;
  if (!response.ok) {
    const message = data?.error?.message || data?.error_description || `Spotify API error (${response.status})`;
    throw new Error(message);
  }
  return data;
}

export async function getAllPlaylists(session) {
  let url = "/me/playlists?limit=50";
  const all = [];
  while (url) {
    const data = await spotifyFetch(session, url);
    all.push(...(data.items || []));
    url = data.next ? data.next.replace(API, "") : null;
  }
  return all;
}

export async function getPlaylistTracks(session, playlistId) {
  let url = `/playlists/${playlistId}/items?limit=100&additional_types=track`;
  const all = [];
  while (url) {
    const data = await spotifyFetch(session, url);
    all.push(...(data.items || []));
    url = data.next ? data.next.replace(API, "") : null;
  }
  return all;
}

export function randomState() {
  return crypto.randomBytes(24).toString("hex");
}