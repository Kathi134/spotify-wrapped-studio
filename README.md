# Spotify Wrapped Studio

A locally hosted React + Express PWA for importing playlists, rating tracks, tie-breaking equal scores and exporting a ranked playlist to Spotify.

## Requirements

- Node.js 20+ (recommended)
- Spotify Premium (required by Spotify's Web Playback SDK)
- A Spotify Developer app

## 1. Configure Spotify

1. Open https://developer.spotify.com/dashboard and create an app.
2. In the app settings, add this exact Redirect URI:
   `http://127.0.0.1:3001/api/auth/callback`
3. Copy `.env.example` to `.env`.
4. Add your Client ID and Client Secret to `.env`.
5. Keep `.env` private; never commit or share it.

The app requests these OAuth scopes:
- `playlist-read-private`
- `playlist-read-collaborative`
- `playlist-modify-private`
- `playlist-modify-public`
- `streaming`
- `user-read-email`
- `user-read-private`
- `user-read-playback-state`
- `user-modify-playback-state`

## 2. Install and run on Windows PowerShell

```powershell
npm install
Copy-Item .env.example .env
notepad .env
npm run dev
```

Open **http://127.0.0.1:5173** and click **Connect Spotify**.

For a production-style local build:

```powershell
npm run build
npm start
```

Then open **http://127.0.0.1:3001**.

## 3. App behavior

- Create a wrapped with title, year and selected playlists.
- Import all available tracks from those playlists.
- Deduplicate by Spotify track ID while retaining all source playlist names.
- Rate tracks with non-negative values and up to two decimal places.
- Sort the table by title, artist, source playlist or rating.
- Player previous/next follows the currently visible, sorted and filtered track list.
- Tie-break equal ratings with up/down controls.
- Normalize rated tracks so the lowest score becomes 0 and score gaps become the smallest equivalent integer steps.
- Delete wrapped collections and their tracks, playlists and ratings.
- Export the top N rated tracks to a new private Spotify playlist.
- Use the mobile bottom navigation and responsive track views on smaller screens.

## Spotify API notes

- Spotify does not expose playlist folder structure or original playlist creation dates in its standard Web API. The playlist picker therefore searches names; an original-created-year filter cannot be implemented reliably.
- The Web Playback SDK requires Premium and a browser that supports the required encrypted media extensions. The browser player appears as a Spotify Connect device. If playback does not start, select **Wrapped Studio** as the active device in Spotify and try again.
- The app uses Spotify's current playlist item endpoint (`/playlists/{id}/items`) for reading and adding tracks. Spotify API access and endpoint availability can depend on the app's developer mode and Spotify's current platform policies.
- This is a personal local-use starter, not a hosted multi-user production service. Express's default in-memory session store is suitable only for local development. Use a persistent session store and HTTPS before deployment.
- Ratings are stored locally in `data/wrapped-studio.sqlite`. Back up that file to preserve your wrapped collections.

## Important implementation detail

Playlist date filtering: Spotify playlist objects do not include a dependable `created_at` field. The UI explicitly explains this rather than pretending that a playlist's creation year can be inferred. If you want, add your own year tags or use playlist names such as `2026 — ...`.
