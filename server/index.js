import "dotenv/config";
import express from "express";
import session from "express-session";
import path from "node:path";
import { fileURLToPath } from "node:url";
import db from "./db.js";
import {
  authUrl, exchangeCode, randomState, spotifyFetch,
  getAllPlaylists, getPlaylistTracks
} from "./spotify.js";

const app = express();
const PORT = Number(process.env.PORT || 3001);
const __dirname = path.dirname(fileURLToPath(import.meta.url));

if (!process.env.SPOTIFY_CLIENT_ID || !process.env.SPOTIFY_CLIENT_SECRET) {
  console.warn("Spotify credentials missing. Copy .env.example to .env and configure it.");
}

app.use(express.json({ limit: "2mb" }));
app.use(session({
  secret: process.env.SESSION_SECRET || "local-dev-change-me",
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    sameSite: "lax",
    secure: false,
    maxAge: 30 * 24 * 60 * 60 * 1000
  }
}));

const requireSpotify = (req, res, next) => {
  if (!req.session.spotify) {
    return res.status(401).json({ error: "Connect Spotify first." });
  }
  next();
};

app.get("/api/auth/login", (req, res) => {
  const state = randomState();
  req.session.oauthState = state;
  res.redirect(authUrl(state));
});

app.get("/api/auth/callback", async (req, res) => {
  try {
    if (!req.query.code || req.query.state !== req.session.oauthState) {
      return res.status(400).send("Spotify authorization failed: invalid state.");
    }

    req.session.spotify = await exchangeCode(req.query.code);
    delete req.session.oauthState;

    res.redirect("http://127.0.0.1:5173/?connected=1");
  } catch (error) {
    res.status(500).send(`Spotify authorization error: ${error.message}`);
  }
});

app.post("/api/auth/logout", (req, res) => {
  req.session.destroy(() => res.json({ ok: true }));
});

app.get("/api/me", requireSpotify, async (req, res) => {
  try {
    const me = await spotifyFetch(req.session, "/me");
    res.json({
      id: me.id,
      name: me.display_name,
      image: me.images?.[0]?.url || null
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get("/api/token", requireSpotify, async (req, res) => {
  try {
    if (req.session.spotify.expires_at < Date.now() + 60_000) {
      await spotifyFetch(req.session, "/me");
    }

    res.json({ access_token: req.session.spotify.access_token });
  } catch (e) {
    res.status(401).json({ error: e.message });
  }
});

app.get("/api/playlists", requireSpotify, async (req, res) => {
  try {
    const playlists = await getAllPlaylists(req.session);

    res.json(playlists.map(p => ({
      id: p.id,
      name: p.name,
      image: p.images?.[0]?.url || null,
      total: p.items?.total ?? p.tracks?.total ?? 0,
      owner: p.owner?.display_name || p.owner?.id,
      ownerId: p.owner?.id,
      owned: p.owner?.id === (req.query.userId || "")
    })));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get("/api/wrapped", (req, res) => {
  const rows = db.prepare(`
    SELECT w.*, COUNT(t.id) AS track_count
    FROM wrapped w
    LEFT JOIN wrapped_tracks t ON t.wrapped_id = w.id
    GROUP BY w.id
    ORDER BY w.created_at DESC
  `).all();

  res.json(rows);
});

app.post("/api/wrapped", requireSpotify, async (req, res) => {
  const { title, year, playlistIds } = req.body;

  if (
    !title?.trim() ||
    !Number.isInteger(Number(year)) ||
    !Array.isArray(playlistIds) ||
    !playlistIds.length
  ) {
    return res.status(400).json({
      error: "Enter a title, year and select at least one playlist."
    });
  }

  try {
    const playlists = await getAllPlaylists(req.session);
    const selected = playlists.filter(p => playlistIds.includes(p.id));

    if (selected.length !== playlistIds.length) {
      return res.status(400).json({
        error: "One or more playlists are no longer accessible."
      });
    }

    const create = db.prepare(
      "INSERT INTO wrapped (title, year) VALUES (?, ?)"
    );

    const result = create.run(title.trim(), Number(year));
    const wrappedId = Number(result.lastInsertRowid);

    const addPlaylist = db.prepare(`
      INSERT INTO wrapped_playlists
      (wrapped_id, playlist_id, playlist_name)
      VALUES (?, ?, ?)
    `);

    const addTrack = db.prepare(`
      INSERT INTO wrapped_tracks
      (wrapped_id, spotify_id, uri, title, artists, album, image, source_playlists)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(wrapped_id, spotify_id) DO UPDATE SET
      source_playlists = excluded.source_playlists
    `);

    const collected = new Map();

    for (const playlist of selected) {
      addPlaylist.run(wrappedId, playlist.id, playlist.name);

      const items = await getPlaylistTracks(req.session, playlist.id);

      for (const item of items) {
        // Support both legacy and newer Spotify playlist response formats.
        const track = item?.item ?? item?.track;

        if (
          !track?.id ||
          track.type !== "track" ||
          !track.uri ||
          !track.name
        ) {
          continue;
        }

        const existing = collected.get(track.id);
        const sources = existing ? existing.sources : [];

        if (!sources.includes(playlist.name)) {
          sources.push(playlist.name);
        }

        collected.set(track.id, { track, sources });
      }
    }

    const tx = db.transaction(() => {
      for (const { track, sources } of collected.values()) {
        addTrack.run(
          wrappedId,
          track.id,
          track.uri,
          track.name,
          (track.artists || []).map(a => a.name).join(", "),
          track.album?.name || "",
          track.album?.images?.[0]?.url || "",
          JSON.stringify(sources)
        );
      }
    });

    tx();

    res.json({
      id: wrappedId,
      title: title.trim(),
      year: Number(year),
      track_count: collected.size
    });
  } catch (e) {
    console.error("Wrapped import error:", e);
    res.status(500).json({ error: e.message });
  }
});

app.delete("/api/wrapped/:id", (req, res) => {
  const result = db.prepare("DELETE FROM wrapped WHERE id = ?").run(req.params.id);

  if (!result.changes) {
    return res.status(404).json({ error: "Wrapped not found." });
  }

  res.status(204).end();
});

app.get("/api/wrapped/:id", (req, res) => {
  const wrapped = db.prepare(
    "SELECT * FROM wrapped WHERE id = ?"
  ).get(req.params.id);

  if (!wrapped) {
    return res.status(404).json({ error: "Wrapped not found." });
  }

  const playlists = db.prepare(`
    SELECT playlist_id, playlist_name
    FROM wrapped_playlists
    WHERE wrapped_id = ?
  `).all(req.params.id);

  const tracks = db.prepare(`
    SELECT *
    FROM wrapped_tracks
    WHERE wrapped_id = ?
  `).all(req.params.id).map(t => ({
    ...t,
    source_playlists: JSON.parse(t.source_playlists)
  }));

  res.json({ ...wrapped, playlists, tracks });
});

app.patch("/api/wrapped/:id/tracks/:trackId", (req, res) => {
  const rating = req.body.rating;

  if (
    rating !== null &&
    (
      typeof rating !== "number" ||
      !Number.isFinite(rating) ||
      rating < 0
    )
  ) {
    return res.status(400).json({
      error: "Rating must be a non-negative number."
    });
  }

  if (
    rating !== null &&
    Math.round(rating * 100) !== rating * 100
  ) {
    return res.status(400).json({
      error: "Use no more than two decimal places."
    });
  }

  const result = db.prepare(`
    UPDATE wrapped_tracks
    SET rating = ?
    WHERE wrapped_id = ? AND id = ?
  `).run(rating, req.params.id, req.params.trackId);

  if (!result.changes) {
    return res.status(404).json({ error: "Track not found." });
  }

  res.json({ ok: true });
});

app.put("/api/wrapped/:id/ties", (req, res) => {
  const { rating, orderedTrackIds } = req.body;

  if (typeof rating !== "number" || !Array.isArray(orderedTrackIds)) {
    return res.status(400).json({ error: "Invalid tie ordering." });
  }

  const update = db.prepare(`
    UPDATE wrapped_tracks
    SET tie_order = ?
    WHERE wrapped_id = ? AND id = ? AND rating = ?
  `);

  const tx = db.transaction(() => {
    orderedTrackIds.forEach((id, index) => {
      update.run(index, req.params.id, id, rating);
    });
  });

  tx();
  res.json({ ok: true });
});

app.post("/api/wrapped/:id/normalize", (req, res) => {
  const wrapped = db.prepare("SELECT id FROM wrapped WHERE id = ?").get(req.params.id);

  if (!wrapped) {
    return res.status(404).json({ error: "Wrapped not found." });
  }

  const tracks = db.prepare(`
    SELECT id, rating
    FROM wrapped_tracks
    WHERE wrapped_id = ? AND rating IS NOT NULL
  `).all(req.params.id);
  const scaled = tracks.map(track => Math.round(track.rating * 100));

  if (scaled.some(rating => !Number.isSafeInteger(rating))) {
    return res.status(400).json({
      error: "Ratings are too large to normalize safely."
    });
  }

  const gcd = (a, b) => {
    while (b) [a, b] = [b, a % b];
    return a;
  };
  const minimum = scaled.reduce((lowest, rating) => Math.min(lowest, rating), Infinity);
  const offsets = scaled.map(rating => rating - minimum);
  const step = offsets.reduce((common, offset) => gcd(common, offset), 0);
  const update = db.prepare("UPDATE wrapped_tracks SET rating = ? WHERE id = ?");

  const tx = db.transaction(() => {
    tracks.forEach((track, index) => {
      update.run(step ? offsets[index] / step : 0, track.id);
    });
  });

  tx();
  res.json({ ok: true, count: tracks.length });
});

app.post("/api/wrapped/:id/export", requireSpotify, async (req, res) => {
  const count = Number(req.body.count);

  if (!Number.isInteger(count) || count < 1) {
    return res.status(400).json({
      error: "Choose a positive number of tracks."
    });
  }

  try {
    const wrapped = db.prepare(
      "SELECT * FROM wrapped WHERE id = ?"
    ).get(req.params.id);

    if (!wrapped) {
      return res.status(404).json({ error: "Wrapped not found." });
    }

    const tracks = db.prepare(`
      SELECT spotify_id, uri
      FROM wrapped_tracks
      WHERE wrapped_id = ? AND rating IS NOT NULL
      ORDER BY rating DESC, tie_order ASC, title COLLATE NOCASE ASC
      LIMIT ?
    `).all(req.params.id, count);

    if (!tracks.length) {
      return res.status(400).json({
        error: "Rate at least one song before exporting."
      });
    }

    const playlist = await spotifyFetch(req.session, "/me/playlists", {
      method: "POST",
      body: JSON.stringify({
        name: `${wrapped.title} — Top ${tracks.length}`,
        description: `Created with Wrapped Studio · ${wrapped.year}`,
        public: false
      })
    });

    for (let i = 0; i < tracks.length; i += 100) {
      await spotifyFetch(req.session, `/playlists/${playlist.id}/items`, {
        method: "POST",
        body: JSON.stringify({
          uris: tracks.slice(i, i + 100).map(t => t.uri)
        })
      });
    }

    res.json({
      playlist_url: playlist.external_urls?.spotify,
      playlist_name: playlist.name,
      count: tracks.length
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.put("/api/playback/play", requireSpotify, async (req, res) => {
  try {
    const { deviceId, uri } = req.body;

    if (!deviceId || !uri) {
      return res.status(400).json({
        error: "Missing playback device or track."
      });
    }

    await spotifyFetch(
      req.session,
      `/me/player/play?device_id=${encodeURIComponent(deviceId)}`,
      {
        method: "PUT",
        body: JSON.stringify({ uris: [uri] })
      }
    );

    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.use(express.static(path.resolve(__dirname, "../dist")));

app.get("*", (req, res, next) => {
  if (req.path.startsWith("/api")) return next();
  res.sendFile(path.resolve(__dirname, "../dist/index.html"));
});

app.listen(PORT, "127.0.0.1", () => {
  console.log(`Wrapped Studio backend: http://127.0.0.1:${PORT}`);
});