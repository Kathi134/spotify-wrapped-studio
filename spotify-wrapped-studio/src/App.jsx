import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Album, ArrowDown, ArrowLeft, ArrowUp, Check, ChevronDown, CircleHelp,
  Disc3, ExternalLink, Headphones, ListMusic, LoaderCircle, LogOut,
  Music2, Pause, Play, Plus, Search, SkipBack, SkipForward, SlidersHorizontal,
  Sparkles, Star, Trash2, Upload, X
} from "lucide-react";

const api = async (url, options = {}) => {
  const response = await fetch(url, {
    credentials: "include",
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
    ...options
  });
  const data = response.status === 204 ? null : await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data?.error || `Request failed (${response.status})`);
  return data;
};

function useSpotifyPlayer(enabled) {
  const playerRef = useRef(null);
  const [deviceId, setDeviceId] = useState(null);
  const [status, setStatus] = useState("Loading player…");
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let player;
    if (!enabled) {
      setDeviceId(null);
      setStatus("Connect Spotify to play");
      setPlaying(false);
      return;
    }

    const init = async () => {
      try {
        if (cancelled) return;
        if (!window.Spotify) throw new Error("Spotify player SDK has not loaded. Refresh and try again.");
        player = new window.Spotify.Player({
          name: "Wrapped Studio",
          volume: 0.8,
          getOAuthToken: async cb => {
            const fresh = await api("/api/token");
            cb(fresh.access_token);
          }
        });
        playerRef.current = player;
        player.addListener("ready", ({ device_id }) => {
          if (!cancelled) {
            setDeviceId(device_id);
            setStatus("Ready to play");
          }
        });
        player.addListener("not_ready", () => {
          if (!cancelled) {
            setDeviceId(null);
            setPlaying(false);
            setStatus("Player disconnected");
          }
        });
        player.addListener("player_state_changed", state => {
          if (!state || cancelled) return;
          setPlaying(!state.paused);
        });
        ["initialization_error", "authentication_error", "account_error", "playback_error"].forEach(name => {
          player.addListener(name, ({ message }) => { if (!cancelled) setStatus(message); });
        });
        setStatus("Connecting to Spotify…");
        await player.connect();
      } catch (e) { if (!cancelled) setStatus(e.message); }
    };

    const loadSdk = () => {
      if (window.Spotify) {
        init();
        return;
      }
      window.onSpotifyWebPlaybackSDKReady = init;
      if (!document.querySelector('script[data-spotify-sdk]')) {
        const script = document.createElement("script");
        script.src = "https://sdk.scdn.co/spotify-player.js";
        script.async = true;
        script.dataset.spotifySdk = "true";
        document.body.appendChild(script);
      }
    };
    loadSdk();
    return () => {
      cancelled = true;
      player?.disconnect();
      if (playerRef.current === player) playerRef.current = null;
    };
  }, [enabled]);

  return { player: playerRef.current, deviceId, status, playing, setPlaying };
}

export default function App() {
  const [me, setMe] = useState(null);
  const [wrappedList, setWrappedList] = useState([]);
  const [active, setActive] = useState(null);
  const [page, setPage] = useState("home");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState("");
  const spotifyPlayer = useSpotifyPlayer(Boolean(me));

  const refreshWrapped = async () => setWrappedList(await api("/api/wrapped"));
  useEffect(() => {
    api("/api/me").then(setMe).catch(() => {});
    refreshWrapped().catch(() => {});
    if (new URLSearchParams(location.search).has("connected")) {
      history.replaceState({}, "", "/");
      setToast("Spotify connected successfully");
    }
  }, []);

  const notify = msg => { setToast(msg); setTimeout(() => setToast(""), 3200); };
  const run = async fn => {
    setError(""); setBusy(true);
    try { await fn(); } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  };

  const openWrapped = async id => run(async () => {
    const data = await api(`/api/wrapped/${id}`);
    setActive(data); setPage("work");
  });

  const deleteWrapped = async id => {
    await api(`/api/wrapped/${id}`, { method: "DELETE" });
    setWrappedList(current => current.filter(w => w.id !== id));
    setActive(null);
    setPage("home");
    notify("Wrapped deleted");
  };

  const logout = async () => {
    await api("/api/auth/logout", { method: "POST" });
    setMe(null); notify("Disconnected from Spotify");
  };

  return <div className="app-shell">
    <aside className="sidebar">
      <div className="brand"><div className="brand-mark"><span /></div><span>wrapped<span className="brand-light">studio</span></span></div>
      <div className="side-label">WORKSPACE</div>
      <button className={`nav-item ${page === "home" ? "selected" : ""}`} onClick={() => setPage("home")}><Disc3 size={19}/> Overview</button>
      <button className={`nav-item ${page === "create" ? "selected" : ""}`} onClick={() => setPage("create")}><Plus size={19}/> Create wrapped</button>
      <div className="side-divider"/>
      <div className="side-label">YOUR WRAPPED</div>
      <div className="side-list">
        {wrappedList.map(w => <button key={w.id} className="side-wrapped" onClick={() => openWrapped(w.id)}><span className="side-cover"><Music2 size={15}/></span><span>{w.title}<small>{w.year} · {w.track_count} tracks</small></span></button>)}
        {!wrappedList.length && <p className="muted small side-empty">Your annual collections will appear here.</p>}
      </div>
      <div className="sidebar-bottom">
        {me ? <div className="profile-chip"><div className="avatar">{me.image ? <img src={me.image}/> : me.name?.[0] || "S"}</div><span>{me.name || "Spotify connected"}<small>Spotify account</small></span><button title="Disconnect" onClick={logout}><LogOut size={15}/></button></div> : <a className="connect-mini" href="/api/auth/login">Connect Spotify <ExternalLink size={14}/></a>}
      </div>
    </aside>

    <main className="main">
      <header className="topbar">
        <div className="crumb"><span>Workspace</span><span className="slash">/</span><b>{page === "create" ? "New wrapped" : page === "work" ? active?.title || "Wrapped" : "Overview"}</b></div>
        <div className="top-actions">
          <span className="local-tag"><span className="green-dot"/> Local workspace</span>
          {me ? <div className="top-user">{me.image && <img src={me.image}/>} {me.name}</div> : <a className="btn btn-green btn-small" href="/api/auth/login">Connect Spotify</a>}
        </div>
      </header>

      {error && <div className="error-banner"><span>{error}</span><button onClick={() => setError("")}><X size={16}/></button></div>}
      {busy && <div className="loading-line"/>}

      {page === "home" && <Home me={me} wrappedList={wrappedList} onCreate={() => setPage("create")} onOpen={openWrapped}/>}
      {page === "create" && <Create me={me} onCreated={async id => { await refreshWrapped(); await openWrapped(id); notify("Your wrapped is ready"); }}/>}
      {page === "work" && active && <Workspace wrapped={active} player={spotifyPlayer.player} deviceId={spotifyPlayer.deviceId} playing={spotifyPlayer.playing} setPlaying={spotifyPlayer.setPlaying} playerStatus={spotifyPlayer.status} onRefresh={async () => setActive(await api(`/api/wrapped/${active.id}`))} onDelete={deleteWrapped} notify={notify}/>}
      {toast && <div className="toast"><Check size={16}/>{toast}</div>}
    </main>
  </div>;
}

function Home({ me, wrappedList, onCreate, onOpen }) {
  const totalTracks = wrappedList.reduce((n, w) => n + (w.track_count || 0), 0);
  return <div className="content">
    <section className="hero">
      <div className="hero-copy">
        <div className="eyebrow"><Sparkles size={14}/> YOUR MUSIC, YOUR RULES</div>
        <h1>Make the year<br/><em>sound like you.</em></h1>
        <p>Collect your favourite tracks, give every song its score, then shape the definitive soundtrack of your year.</p>
        <button className="btn btn-green" onClick={onCreate}><Plus size={18}/> Create a wrapped</button>
      </div>
      <div className="hero-art">
        <div className="art-orbit orbit-one"/><div className="art-orbit orbit-two"/>
        <div className="art-disc"><div className="disc-center"><span>WS</span></div></div>
        <div className="floating-note note-a">♪</div><div className="floating-note note-b">♫</div>
        <div className="art-caption">YOUR YEAR<br/><b>ON REPEAT</b></div>
      </div>
    </section>

    <section className="stats-row">
      <Stat label="YOUR WRAPPED" value={wrappedList.length.toString().padStart(2, "0")} icon={<Disc3 size={17}/>}/>
      <Stat label="TRACKS COLLECTED" value={totalTracks.toLocaleString()} icon={<Music2 size={17}/>}/>
      <Stat label="ACCOUNT" value={me ? "CONNECTED" : "OFFLINE"} icon={<Headphones size={17}/>}/>
    </section>

    <section className="section-head">
      <div><div className="eyebrow">THE ARCHIVE</div><h2>Your wrapped collections</h2></div>
      <button className="text-button" onClick={onCreate}>New collection <Plus size={16}/></button>
    </section>
    {wrappedList.length ? <div className="wrapped-grid">{wrappedList.map((w, i) => <button className="wrapped-card" key={w.id} onClick={() => onOpen(w.id)}>
      <div className={`collection-art art-${i % 4}`}><span>{w.year}</span><Music2 size={44}/><small>WRAPPED STUDIO</small></div>
      <div className="card-title">{w.title}</div><div className="card-sub">{w.track_count} tracks <span>·</span> Created {new Date(w.created_at).toLocaleDateString()}</div>
    </button>)}</div> : <div className="empty-state"><div className="empty-icon"><ListMusic size={28}/></div><h3>No wrapped yet</h3><p>Your first annual playlist collection starts here.</p><button className="btn btn-outline" onClick={onCreate}>Create your first wrapped <ArrowUp size={16}/></button></div>}
    {!me && <div className="connect-callout"><div><b>Connect your Spotify account</b><p>Import your playlists, listen in the app and publish your final ranking.</p></div><a className="btn btn-green" href="/api/auth/login">Connect Spotify <ExternalLink size={15}/></a></div>}
  </div>;
}

function Stat({ label, value, icon }) {
  return <div className="stat"><div className="stat-icon">{icon}</div><div><div className="stat-label">{label}</div><div className="stat-value">{value}</div></div></div>;
}

function Create({ me, onCreated }) {
  const [title, setTitle] = useState("My 2026 Wrapped");
  const [year, setYear] = useState(new Date().getFullYear());
  const [playlists, setPlaylists] = useState([]);
  const [selected, setSelected] = useState([]);
  const [search, setSearch] = useState("");
  const [ownerOnly, setOwnerOnly] = useState(true);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState("");
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (!me) return;
    api("/api/playlists").then(p => { setPlaylists(p); setLoaded(true); }).catch(e => setErr(e.message));
  }, [me]);

  const filtered = playlists.filter(p =>
    (!ownerOnly || p.ownerId === me?.id) &&
    p.name.toLowerCase().includes(search.toLowerCase())
  );
  const toggle = id => setSelected(s => s.includes(id) ? s.filter(x => x !== id) : [...s, id]);

  const create = async () => {
    setErr("");
    if (!me) { setErr("Connect Spotify before creating a wrapped."); return; }
    if (!title.trim() || !selected.length) { setErr("Add a title and select at least one playlist."); return; }
    setLoading(true);
    try {
      const result = await api("/api/wrapped", { method: "POST", body: JSON.stringify({ title, year: Number(year), playlistIds: selected }) });
      await onCreated(result.id);
    } catch (e) { setErr(e.message); }
    finally { setLoading(false); }
  };

  return <div className="content narrow">
    <div className="page-intro"><div className="eyebrow">START A NEW COLLECTION</div><h1>Create your <em>wrapped.</em></h1><p>Bring together the playlists that defined your year.</p></div>
    <div className="form-panel">
      <div className="form-section-title"><span className="step">01</span><div><b>Name your wrapped</b><small>Give this collection a title and year.</small></div></div>
      <label className="field-label">WRAPPED TITLE</label><input className="text-input" value={title} onChange={e => setTitle(e.target.value)} placeholder="e.g. The soundtrack of 2026"/>
      <label className="field-label">YEAR</label><input className="text-input year-input" type="number" min="1900" max="2100" value={year} onChange={e => setYear(e.target.value)}/>
      <div className="form-divider"/>
      <div className="form-section-title"><span className="step">02</span><div><b>Choose source playlists</b><small>Select the playlists you want to bring together.</small></div></div>
      {!me ? <div className="playlist-connect"><p>Connect Spotify to load your playlists.</p><a className="btn btn-green" href="/api/auth/login">Connect Spotify</a></div> : <>
        <div className="playlist-toolbar">
          <div className="searchbox"><Search size={17}/><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search your playlists…"/>{search && <button onClick={() => setSearch("")}><X size={14}/></button>}</div>
          <span className="selected-count">{selected.length} selected</span>
        </div>
        <div className="playlist-list">
          {loading && <div className="list-loading"><LoaderCircle className="spin"/> Importing tracks from Spotify…</div>}
          {!loaded && !err && <div className="list-loading"><LoaderCircle className="spin"/> Loading your playlists…</div>}
          {loaded && filtered.map(p => <button key={p.id} className={`playlist-option ${selected.includes(p.id) ? "checked" : ""}`} onClick={() => toggle(p.id)}>
            <div className="playlist-thumb">{p.image ? <img src={p.image}/> : <Music2 size={18}/>}</div>
            <div className="playlist-info"><b>{p.name}</b><small>{p.total} tracks · {p.owner}</small></div>
            <span className={`checkmark ${selected.includes(p.id) ? "on" : ""}`}>{selected.includes(p.id) && <Check size={14}/>}</span>
          </button>)}
          {loaded && !filtered.length && <div className="no-results">No playlists match that search.</div>}
        </div>
        <div className="filter-note"><CircleHelp size={15}/> Spotify does not expose original playlist creation dates. This list can be filtered by name; date-based filtering is not available from the API.</div>
      </>}
      {err && <div className="inline-error">{err}</div>}
      <div className="form-footer"><span>{selected.length} playlists · duplicates will be merged</span><button className="btn btn-green" disabled={loading || !me} onClick={create}>{loading ? <LoaderCircle className="spin"/> : <><Sparkles size={17}/> Build wrapped</>}</button></div>
    </div>
  </div>;
}

function Workspace({ wrapped, player, deviceId, playing, setPlaying, playerStatus, onRefresh, onDelete, notify }) {
  const [view, setView] = useState("table");
  const [sort, setSort] = useState("title");
  const [direction, setDirection] = useState("asc");
  const [query, setQuery] = useState("");
  const [currentId, setCurrentId] = useState(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportCount, setExportCount] = useState(50);
  const [exporting, setExporting] = useState(false);
  const [normalizing, setNormalizing] = useState(false);
  const [exportResult, setExportResult] = useState(null);
  const [ratingInput, setRatingInput] = useState("");

  const tracks = useMemo(() => {
    const list = [...wrapped.tracks].filter(t =>
      `${t.title} ${t.artists} ${t.source_playlists.join(" ")}`.toLowerCase().includes(query.toLowerCase())
    );
    list.sort((a, b) => {
      let cmp = 0;
      if (sort === "title") cmp = a.title.localeCompare(b.title);
      if (sort === "artist") cmp = a.artists.localeCompare(b.artists);
      if (sort === "playlist") cmp = (a.source_playlists[0] || "").localeCompare(b.source_playlists[0] || "");
      if (sort === "rating") cmp = (a.rating ?? -1) - (b.rating ?? -1);
      if (sort === "rank") cmp = (a.rating ?? -1) - (b.rating ?? -1) || a.tie_order - b.tie_order;
      return direction === "asc" ? cmp : -cmp;
    });
    return list;
  }, [wrapped.tracks, sort, direction, query]);

  const ranked = useMemo(() => [...wrapped.tracks].sort((a,b) =>
    (b.rating ?? -1) - (a.rating ?? -1) || a.tie_order - b.tie_order || a.title.localeCompare(b.title)
  ), [wrapped.tracks]);
  const current = tracks.find(t => t.id === currentId) || tracks[0] || null;

  const saveRating = async (track, value) => {
    const rating = value === "" ? null : Number(value);
    if (rating !== null && (!Number.isFinite(rating) || rating < 0 || Math.round(rating * 100) !== rating * 100)) {
      notify("Enter a non-negative rating with up to two decimals."); return;
    }
    await api(`/api/wrapped/${wrapped.id}/tracks/${track.id}`, { method: "PATCH", body: JSON.stringify({ rating }) });
    await onRefresh();
    notify(rating === null ? "Rating cleared" : `Rated ${track.title}: ${rating.toFixed(2)}`);
  };

  const moveTie = async (track, delta) => {
    const group = ranked.filter(t => t.rating === track.rating);
    const index = group.findIndex(t => t.id === track.id);
    const next = index + delta;
    if (next < 0 || next >= group.length) return;
    [group[index], group[next]] = [group[next], group[index]];
    await api(`/api/wrapped/${wrapped.id}/ties`, {
      method: "PUT",
      body: JSON.stringify({ rating: track.rating, orderedTrackIds: group.map(t => t.id) })
    });
    await onRefresh();
  };

  const playTrack = async track => {
    setCurrentId(track.id);
    setRatingInput(track.rating == null ? "" : String(track.rating));
    try {
      if (!deviceId) { notify("Spotify player is still connecting. Try again in a moment."); return; }
      await api("/api/playback/play", { method: "PUT", body: JSON.stringify({ deviceId, uri: track.uri }) });
    } catch (e) { notify(e.message); }
  };

  const exportPlaylist = async () => {
    setExporting(true); setExportResult(null);
    try {
      const result = await api(`/api/wrapped/${wrapped.id}/export`, { method: "POST", body: JSON.stringify({ count: Number(exportCount) }) });
      setExportResult(result); notify("Spotify playlist created");
    } catch (e) { notify(e.message); }
    finally { setExporting(false); }
  };

  const normalizeRanking = async () => {
    if (!window.confirm("Normalize all rated tracks? This will replace their current ratings.")) return;
    setNormalizing(true);
    try {
      const result = await api(`/api/wrapped/${wrapped.id}/normalize`, { method: "POST" });
      await onRefresh();
      notify(`Normalized ${result.count} ratings`);
    } catch (e) {
      notify(e.message);
    } finally {
      setNormalizing(false);
    }
  };

  const deleteCollection = () => {
    if (window.confirm(`Delete "${wrapped.title}" and all of its ratings? This cannot be undone.`)) {
      onDelete(wrapped.id).catch(e => notify(e.message));
    }
  };

  const rated = wrapped.tracks.filter(t => t.rating !== null).length;
  return <div className="content">
    <div className="wrapped-heading">
      <div className={`large-cover cover-${wrapped.year % 4}`}><span>{wrapped.year}</span><Music2 size={55}/><small>WRAPPED STUDIO</small></div>
      <div className="wrapped-meta"><div className="eyebrow">YOUR ANNUAL COLLECTION · {wrapped.year}</div><h1>{wrapped.title}</h1><p>{wrapped.playlists.length} source playlists <span>·</span> {wrapped.tracks.length} unique tracks</p><div className="progress-wrap"><div className="progress-label"><span>RATING PROGRESS</span><b>{rated} / {wrapped.tracks.length}</b></div><div className="progress"><span style={{width: `${wrapped.tracks.length ? rated / wrapped.tracks.length * 100 : 0}%`}}/></div></div></div>
      <div className="wrapped-actions"><button className="btn btn-outline delete-wrapped" onClick={deleteCollection}><Trash2 size={16}/> Delete</button><button className="btn btn-green export-top" onClick={() => setExportOpen(true)}><Upload size={17}/> Export to Spotify</button></div>
    </div>

    <div className="workspace-toolbar">
      <div className="view-tabs"><button className={view === "table" ? "active" : ""} onClick={() => setView("table")}><ListMusic size={16}/> Table</button><button className={view === "player" ? "active" : ""} onClick={() => setView("player")}><Headphones size={16}/> Player</button><button className={view === "rank" ? "active" : ""} onClick={() => setView("rank")}><SlidersHorizontal size={16}/> Fine-tune</button></div>
      <div className="table-search"><Search size={16}/><input value={query} onChange={e => setQuery(e.target.value)} placeholder="Find a song…"/></div>
    </div>

    {view === "table" && <div className="table-panel">
      <div className="table-topline"><span>{tracks.length} TRACKS</span><div className="sort-control"><span>Sort by</span><select value={sort} onChange={e => setSort(e.target.value)}><option value="title">Song title</option><option value="artist">Artist</option><option value="playlist">Source playlist</option><option value="rating">Rating</option></select><button title="Toggle direction" onClick={() => setDirection(d => d === "asc" ? "desc" : "asc")}>{direction === "asc" ? <ArrowUp size={15}/> : <ArrowDown size={15}/>}</button></div></div>
      <div className="track-table">
        <div className="track-row table-header"><span>#</span><span>TITLE</span><span>SOURCE PLAYLIST</span><span>RATING</span><span></span></div>
        {tracks.map((t, i) => <div className="track-row" key={t.id}>
          <span className="row-number">{String(i + 1).padStart(2, "0")}</span>
          <button className="track-cell" onClick={() => {setCurrentId(t.id); setRatingInput(t.rating == null ? "" : String(t.rating)); setView("player");}}><div className="mini-cover">{t.image ? <img src={t.image}/> : <Album size={17}/>}</div><span><b>{t.title}</b><small>{t.artists}</small></span></button>
          <span className="source-cell">{t.source_playlists.join(", ")}</span>
          <RatingEditor track={t} onSave={saveRating}/>
          <button className="play-row" title="Play track" onClick={() => {setCurrentId(t.id); setView("player"); playTrack(t);}}><Play size={15}/></button>
        </div>)}
        {!tracks.length && <div className="no-results">No songs found.</div>}
      </div>
    </div>}

    {view === "player" && <PlayerView tracks={tracks} current={current} player={player} deviceId={deviceId} playing={playing} setPlaying={setPlaying} sdkStatus={playerStatus} onPlay={playTrack} onSave={saveRating} notify={notify}/>}
    {view === "rank" && <div className="rank-panel">
      <div className="rank-intro"><div><h2>Make the call.</h2><p>Tracks with the same rating are grouped together. Move them up or down to set your personal order. Normalizing shifts the lowest score to 0 and rescales equal gaps to integer steps.</p></div><div className="rank-actions"><div className="rank-legend"><Star size={15}/> Higher rating wins</div><button className="btn btn-outline normalize-button" disabled={!rated || normalizing} onClick={normalizeRanking}>{normalizing ? <LoaderCircle className="spin"/> : <Sparkles size={16}/>} Normalize ranking</button></div></div>
      {ranked.filter(t => t.rating !== null).length === 0 ? <div className="empty-state compact"><Star size={25}/><h3>No ratings yet</h3><p>Rate some tracks first. Equal scores will appear here for tie-breaking.</p><button className="btn btn-outline" onClick={() => setView("table")}>Go rate songs</button></div> :
        <div className="rank-list">{ranked.filter(t => t.rating !== null).map((t, i, arr) => {
          const same = arr.filter(x => x.rating === t.rating);
          const idx = same.findIndex(x => x.id === t.id);
          return <div className="rank-row" key={t.id}><span className="rank-number">{String(i+1).padStart(2,"0")}</span><div className="mini-cover">{t.image ? <img src={t.image}/> : <Music2 size={16}/>}</div><div className="rank-song"><b>{t.title}</b><small>{t.artists}</small></div><span className="rating-pill">{Number(t.rating).toLocaleString(undefined, { maximumFractionDigits: 2 })}</span><div className="move-controls"><button disabled={idx === 0} title="Move up within this rating" onClick={() => moveTie(t, -1)}><ArrowUp size={16}/></button><button disabled={idx === same.length - 1} title="Move down within this rating" onClick={() => moveTie(t, 1)}><ArrowDown size={16}/></button></div></div>;
        })}</div>}
      <div className="rank-footnote">Only songs with a rating are eligible for export. Songs with identical ratings use this manual order.</div>
    </div>}

    {exportOpen && <div className="modal-backdrop" onClick={() => setExportOpen(false)}><div className="modal" onClick={e => e.stopPropagation()}>
      <button className="modal-close" onClick={() => setExportOpen(false)}><X size={18}/></button><div className="eyebrow">THE FINAL CUT</div><h2>Make it official.</h2><p>Choose how many of your highest-rated tracks should make it into a new private Spotify playlist.</p>
      <label className="field-label">NUMBER OF TRACKS</label><input className="text-input" type="number" min="1" max={rated || 1} value={exportCount} onChange={e => setExportCount(e.target.value)}/>
      <div className="export-summary"><span>{rated} rated tracks available</span><span>Sorted by rating + tie-break</span></div>
      {exportResult ? <div className="success-panel"><Check size={20}/><div><b>{exportResult.playlist_name}</b><small>{exportResult.count} tracks added successfully</small><a href={exportResult.playlist_url} target="_blank" rel="noreferrer">Open in Spotify <ExternalLink size={13}/></a></div></div> :
        <button className="btn btn-green btn-full" disabled={exporting || !rated} onClick={exportPlaylist}>{exporting ? <LoaderCircle className="spin"/> : <><Upload size={17}/> Create Spotify playlist</>}</button>}
      <p className="modal-note">A new private playlist will be created in your Spotify library. Only rated tracks are included.</p>
    </div></div>}
  </div>;
}

function RatingEditor({ track, onSave }) {
  const [value, setValue] = useState(track.rating == null ? "" : String(track.rating));
  useEffect(() => setValue(track.rating == null ? "" : String(track.rating)), [track.rating]);
  return <div className="rating-editor"><input type="number" min="0" step="0.01" value={value} placeholder="—" onChange={e => setValue(e.target.value)} onBlur={() => {
    if (value === "" || Number(value) !== track.rating) onSave(track, value);
  }} onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }}/> <span>score</span></div>;
}

function PlayerView({ tracks, current, player, deviceId, playing, setPlaying, sdkStatus, onPlay, onSave, notify }) {
  const [value, setValue] = useState(current?.rating == null ? "" : String(current.rating));

  useEffect(() => setValue(current?.rating == null ? "" : String(current.rating)), [current?.id, current?.rating]);
  const index = tracks.findIndex(t => t.id === current?.id);
  const go = delta => {
    const next = tracks[index + delta];
    if (next) onPlay(next);
  };
  if (!current) return <div className="empty-state"><Music2 size={28}/><h3>No tracks in this view</h3><p>Clear your search to see your collection.</p></div>;

  return <div className="player-panel">
    <div className="player-stage">
      <div className="player-glow"/>
      <div className="album-art-large">{current.image ? <img src={current.image}/> : <div className="album-placeholder"><Disc3 size={70}/></div>}</div>
      <div className="player-track-meta"><div className="eyebrow">NOW IN YOUR WRAPPED</div><h2>{current.title}</h2><p>{current.artists}</p><small>{current.album}</small></div>
      <div className="player-controls">
        <button title="Previous in current sorted list" onClick={() => go(-1)} disabled={index <= 0}><SkipBack size={23} fill="currentColor"/></button>
        <button className="main-play" title="Play / pause" onClick={async () => {
          if (!deviceId) { notify("Player is not ready yet."); return; }
          try {
            if (playing) {
              await player?.pause();
              setPlaying(false);
            } else if (current) {
              await onPlay(current);
            }
          } catch (e) {
            notify(e.message);
          }
        }}>{playing ? <Pause size={23} fill="currentColor"/> : <Play size={23} fill="currentColor"/>}</button>
        <button title="Next in current sorted list" onClick={() => go(1)} disabled={index >= tracks.length - 1}><SkipForward size={23} fill="currentColor"/></button>
      </div>
      <div className="player-status"><span className={deviceId ? "green-dot" : "status-dot"}/>{sdkStatus}</div>
    </div>
    <div className="player-rating">
      <div><div className="eyebrow">YOUR PERSONAL SCORE</div><h3>How does it rank?</h3><p>Give this track a rating from 0 upwards. Decimals are welcome.</p></div>
      <div className="rating-input-large"><input type="number" min="0" step="0.01" value={value} placeholder="—" onChange={e => setValue(e.target.value)} onBlur={() => { if (value === "" || Number(value) !== current.rating) onSave(current, value); }}/><span>score</span></div>
    </div>
    <div className="player-footer"><span>TRACK {index + 1} OF {tracks.length}</span><span>Previous / next follows your current sorted list</span></div>
  </div>;
}