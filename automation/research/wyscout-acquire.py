"""Acquire the original CC BY 4.0 Wyscout public research files, compact five domestic seasons.
Pappalardo & Massucco (2019), Soccer match event dataset, Figshare collection 4415000.
Paper DOI: 10.1038/s41597-019-0247-7. Derived features modified for Wisetoto research.
No current season data or live predictions. Clock minutes are regulation proxies, not exact elapsed time.
"""
import collections, datetime, gc, hashlib, json, pathlib, sys, urllib.request, zipfile

ROOT = pathlib.Path(sys.argv[1])
ROOT.mkdir(parents=True, exist_ok=True)
FILES = {"matches.zip": 14464622, "events.zip": 14464685, "players.json": 15073721, "teams.json": 15073697}
LEAGUES = {"France": "fra.1", "England": "eng.1", "Spain": "esp.1", "Italy": "ita.1", "Germany": "ger.1"}
EXPECTED = {"matches.zip":"c8f92bb7533e5c127e043cee764c991b5c25b4f5e70a65be931baae0b1765ce9","events.zip":"877e015b716ffdeea18f04418e3f24fed307ed03c37ff305cabe1f47c4822a45","players.json":"877a111cb1005b73df5645e9338bd74fb4b496bace2fbc545a72abb3b73efa2e","teams.json":"9f7a4a3b3d92c0be33f40613ad6e6eb4316c3b9771ec74c61a22c9b8ece23a4d"}
manifest = {"source": "https://figshare.com/collections/Soccer_match_event_dataset/4415000",
            "citation": "Pappalardo, Luca; Massucco, Emanuele (2019): Soccer match event dataset. figshare.",
            "paper": "https://doi.org/10.1038/s41597-019-0247-7",
            "license": "CC-BY-4.0", "licenseUrl": "https://creativecommons.org/licenses/by/4.0/",
            "modified": "Five domestic leagues; compact per-match player counts and regulation-minute proxies.",
            "retrievedAt": datetime.datetime.now(datetime.timezone.utc).isoformat(), "files": {}}
for name, fid in FILES.items():
    url = f"https://ndownloader.figshare.com/files/{fid}"
    dest = ROOT / name
    digest = hashlib.sha256()
    n = 0
    with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "Wisetoto research archive/1.0"}), timeout=90) as src, dest.open("wb") as out:
        while True:
            b = src.read(1024 * 1024)
            if not b: break
            n += len(b)
            if n > 600 * 1024 * 1024: raise ValueError("download exceeds limit")
            digest.update(b)
            out.write(b)
    if digest.hexdigest()!=EXPECTED[name]: raise ValueError("source checksum changed "+name)
    manifest["files"][name] = {"url":url,"sha256":digest.hexdigest(),"bytes":n}
    print("WYSCOUT_FILE", name, n, digest.hexdigest(), flush=True)

def read_member(z, name):
    a = [x for x in z.infolist() if pathlib.PurePosixPath(x.filename).name == name]
    if len(a) != 1 or a[0].file_size > 900 * 1024 * 1024: raise ValueError("zip member " + name)
    with z.open(a[0]) as f: return json.load(f)

def ids(rows):
    out = {x["wyId"] for x in rows if isinstance(x.get("wyId"), int)}
    if len(out)!=len(rows): raise ValueError("duplicate or missing reference id")
    return out

player_reference = json.loads((ROOT/"players.json").read_text())
player_ids = ids(player_reference)
# Static archive role only; not a verified match-date position or live roster.
player_roles = {x["wyId"]: (x.get("role") or {}).get("code2") for x in player_reference}
team_ids = ids(json.loads((ROOT/"teams.json").read_text()))
rows, stats = [], {}
seen_global = set()
for country, league in LEAGUES.items():
    with zipfile.ZipFile(ROOT/"matches.zip") as z: matches = read_member(z, f"matches_{country}.json")
    with zipfile.ZipFile(ROOT/"events.zip") as z: events = read_member(z, f"events_{country}.json")
    by_match = collections.defaultdict(list)
    seen_events = set()
    for e in events:
        if e["id"] in seen_events: raise ValueError("duplicate event ID")
        seen_events.add(e["id"])
        by_match[e["matchId"]].append(e)
    counters = collections.Counter()
    goal_types = collections.Counter()
    league_rows = []
    for m in matches:
        mid = m["wyId"]
        if mid in seen_global: raise ValueError("duplicate match ID")
        seen_global.add(mid)
        if m.get("status")!="Played" or m.get("duration")!="Regular": counters["nonregular"]+=1; continue
        sides = {x["side"]:x for x in m["teamsData"].values()}
        if set(sides)!={"home","away"}: raise ValueError("sides")
        h,a = sides["home"],sides["away"]
        if h["teamId"] not in team_ids or a["teamId"] not in team_ids or h["teamId"]==a["teamId"]: raise ValueError("team id")
        hs,aw = h["score"],a["score"]
        if not all(isinstance(x,int) and 0<=x<=30 for x in (hs,aw)): raise ValueError("score")
        t=int(datetime.datetime.strptime(m["dateutc"],"%Y-%m-%d %H:%M:%S").replace(tzinfo=datetime.timezone.utc).timestamp()*1000)
        r={"id":str(mid),"competition":league,"home":str(h["teamId"]),"away":str(a["teamId"]),"hs":hs,"as":aw,"startMs":t,"knownAt":t+172800000,"regulationConfirmed":True}
        pstats={}
        valid=True
        reasons=set()
        for side,team in sides.items():
            f=team.get("formation") or {}
            xi=f.get("lineup") or []
            bench=f.get("bench") or []
            subs=f.get("substitutions") or []
            if not isinstance(subs,list): valid=False;reasons.add("SUBSTITUTION_SCHEMA");break
            starters=[x.get("playerId") for x in xi]
            roster=starters+[x.get("playerId") for x in bench]
            if len(starters)!=11 or len(set(roster))!=len(roster) or not set(roster)<=player_ids or set(roster)&set(pstats): valid=False;reasons.add("LINEUP_OR_ID");break
            for pid in roster:
                pstats[pid]={"id":str(pid),"side":side,"archiveRole":player_roles.get(pid),"starter":pid in starters,"enter":0 if pid in starters else None,"exit":None,"shots":0,"goals":0,"assists":0,"pass":0,"accurate":0,"duelsWon":0,"interceptions":0,"red":False}
            for sub in subs:
                i,o,minute=sub.get("playerIn"),sub.get("playerOut"),sub.get("minute")
                if i not in roster or o not in roster or not isinstance(minute,(int,float)) or not 0<=minute<=130 or pstats[i]["enter"] is not None or pstats[o]["enter"] is None or pstats[o]["exit"] is not None: valid=False;reasons.add("SUBSTITUTION_ID_OR_CLOCK");break
                pstats[i]["enter"]=minute;pstats[o]["exit"]=minute
        score=collections.Counter()
        ev=by_match.get(mid,[])
        if not ev: valid=False;reasons.add("EVENTS_MISSING")
        for e in ev:
            if e.get("matchPeriod") not in ("1H","2H"): continue
            side="home" if e.get("teamId")==h["teamId"] else "away" if e.get("teamId")==a["teamId"] else None
            tags={x.get("id") for x in e.get("tags",[])}
            if side is None: valid=False;reasons.add("EVENT_TEAM");continue
            # Goal tags may appear on the goalkeeper's event too; count only scoring actions.
            shot=e.get("eventName")=="Shot" or e.get("subEventName") in ("Penalty","Free kick shot","Corner")
            own=102 in tags and e.get("eventName") not in ("Save attempt","Goalkeeper leaving line")
            goal=101 in tags and shot and not own
            if 101 in tags or 102 in tags: goal_types[str(e.get("eventName"))+"/"+str(e.get("subEventName"))+"/"+("own" if 102 in tags else "goal")]+=1
            if own: score["away" if side=="home" else "home"]+=1
            elif goal: score[side]+=1
            pid=e.get("playerId")
            if not pid: counters["unassignedEvents"]+=1;continue
            p=pstats.get(pid)
            if p is None or p["side"]!=side: counters["eventPlayerMismatch"]+=1;valid=False;reasons.add("EVENT_PLAYER_OR_SIDE");continue
            p["shots"]+=int(e.get("eventName")=="Shot" or e.get("subEventName") in ("Penalty","Free kick shot"))
            p["goals"]+=int(goal)
            p["assists"]+=int(301 in tags)
            p["pass"]+=int(e.get("eventName")=="Pass")
            p["accurate"]+=int(e.get("eventName")=="Pass" and 1801 in tags)
            p["duelsWon"]+=int(e.get("eventName")=="Duel" and 703 in tags)
            p["interceptions"]+=int(1401 in tags)
            p["red"] |= bool({1701,1703}&tags)
        if score["home"]!=hs or score["away"]!=aw: counters["scoreMismatch"]+=1;valid=False;reasons.add("SCORE_MISMATCH")
        ps=[]
        for p in pstats.values():
            enter,exit=p.pop("enter"),p.pop("exit")
            if enter is not None and exit is not None and exit<enter: valid=False;reasons.add("CLOCK_ORDER")
            if enter is not None and enter>90 and exit is None: counters["stoppageEntryDefaultEnd"]+=1
            # End of regulation is a proxy, not an observed exit timestamp.
            end_proxy=90 if exit is None else min(90,exit)
            p["minutesProxy"]=None if p.pop("red") or enter is None else max(0,end_proxy-min(90,enter))
            p["appeared"]=enter is not None
            if p["appeared"]: ps.append(p)
            elif any(p[k] for k in ("shots","goals","assists","pass","duelsWon","interceptions")): valid=False;reasons.add("EVENT_ON_UNUSED_PLAYER")
        if valid:
            r["players"]=ps
            counters["playerMatches"]+=1
            counters["playerRows"]+=len(ps)
            counters["proxyMinutes"]+=sum(p["minutesProxy"] is not None for p in ps)
        else:
            counters["playerQuarantined"]+=1
            for reason in reasons or {"OTHER"}: counters["exclude_"+reason]+=1
        league_rows.append(r)
    if set(by_match)-{m["wyId"] for m in matches}: raise ValueError("orphan match events")
    stats[league]={"sourceMatches":len(matches),"acceptedScores":len(league_rows),"events":len(events),"goalTagTypes":dict(goal_types),**counters}
    rows.extend(league_rows)
    print("WYSCOUT_LEAGUE",league,json.dumps(stats[league]),flush=True)
    del events,by_match,seen_events,matches
    gc.collect()
manifest["leagueStats"]=stats
manifest["playersReferenceCount"]=len(player_ids)
manifest["teamsReferenceCount"]=len(team_ids)
(ROOT/"manifest.json").write_text(json.dumps(manifest,indent=2))
(ROOT/"domestic-compact.json").write_text(json.dumps(rows,separators=(",",":")))
print("WYSCOUT_ARCHIVE",json.dumps({"manifest":manifest,"rows":len(rows)}),flush=True)
