#!/usr/bin/env python3
"""Regenerates every SVG + the project block of README.md from live GitHub data."""
import os, re, json, io, random, hashlib, urllib.request, urllib.parse
from datetime import datetime, timedelta, timezone

USER = os.environ.get("USERNAME") or os.environ.get("GITHUB_REPOSITORY_OWNER") or "veerabathirannatrajan"
TOKEN = os.environ.get("GH_TOKEN") or os.environ.get("GITHUB_TOKEN") or ""
F = "'Courier New',Consolas,monospace"
OUT = "assets"; os.makedirs(OUT, exist_ok=True)

def http(url, data=None, headers=None, raw=False):
    h = {"User-Agent": "profile-gen"}; h.update(headers or {})
    with urllib.request.urlopen(urllib.request.Request(url, data=data, headers=h), timeout=30) as r:
        b = r.read(); return b if raw else b.decode("utf-8", "replace")

def gh(path):
    h = {"Accept": "application/vnd.github+json"}
    if TOKEN: h["Authorization"] = "Bearer " + TOKEN
    return json.loads(http("https://api.github.com" + path, headers=h))

def esc(t): return re.sub(r"[\x00-\x08\x0b-\x1f]", "", str(t)).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace('"', "&quot;")
def w(n, s): open(f"{OUT}/{n}.svg", "w", encoding="utf-8").write(s)
def trunc(t, n): t = " ".join(str(t or "").split()); return t if len(t) <= n else t[:n-1] + "…"

# ------------------------------------------------------------------ DATA
user = gh(f"/users/{USER}")
repos = [r for r in gh(f"/users/{USER}/repos?per_page=100&sort=pushed") if not r.get("fork")]
stars = sum(r["stargazers_count"] for r in repos)
days, commits_n, prs_n, pinned = [], None, None, []

if TOKEN:
    try:
        q = """query($l:String!){user(login:$l){pinnedItems(first:6,types:REPOSITORY){nodes{... on Repository{name description url stargazerCount primaryLanguage{name}}}}
        contributionsCollection{totalCommitContributions totalPullRequestContributions contributionCalendar{weeks{contributionDays{date contributionCount}}}}}}"""
        g = json.loads(http("https://api.github.com/graphql", json.dumps({"query": q, "variables": {"l": USER}}).encode(),
                            {"Authorization": "Bearer " + TOKEN, "Content-Type": "application/json"}))["data"]["user"]
        cc = g["contributionsCollection"]; commits_n, prs_n = cc["totalCommitContributions"], cc["totalPullRequestContributions"]
        days = [(d["date"], d["contributionCount"]) for wk in cc["contributionCalendar"]["weeks"] for d in wk["contributionDays"]]
        pinned = [{"name": n["name"], "description": n["description"], "html_url": n["url"], "stargazers_count": n["stargazerCount"],
                   "language": (n["primaryLanguage"] or {}).get("name")} for n in g["pinnedItems"]["nodes"] if n]
    except Exception as e: print("graphql failed:", e)

if not days:  # public fallback: scrape the contributions calendar
    html = http(f"https://github.com/users/{USER}/contributions")
    tds = {}
    for tag in re.findall(r"<td[^>]*>", html):
        d, i = re.search(r'data-date="([\d-]+)"', tag), re.search(r'id="(contribution-day-component[^"]+)"', tag)
        if d and i: tds[i.group(1)] = d.group(1)
    for i, txt in re.findall(r'<tool-tip[^>]*for="([^"]+)"[^>]*>([^<]*)</tool-tip>', html):
        if i in tds:
            m = re.match(r"(\d+) contribution", txt.strip()); days.append((tds[i], int(m.group(1)) if m else 0))
    days = sorted(set(days))
days = sorted(days)[-371:]
total = sum(c for _, c in days)
if commits_n is None: commits_n = total
if prs_n is None:
    try: prs_n = gh(f"/search/issues?q=author:{USER}+type:pr")["total_count"]
    except Exception: prs_n = 0
best = cur = 0
prev = None
for d, c in days:
    dt = datetime.strptime(d, "%Y-%m-%d").date()
    cur = cur + 1 if c > 0 and prev and (dt - prev).days == 1 and cur else (1 if c > 0 else 0)
    best = max(best, cur); prev = dt

if not pinned:
    pinned = [{"name": r["name"], "description": r["description"], "html_url": r["html_url"],
               "stargazers_count": r["stargazers_count"], "language": r["language"]} for r in repos[:4]]
pinned = pinned[:4]

logs = []
for r in repos[:5]:
    try:
        for c in gh(f"/repos/{USER}/{r['name']}/commits?per_page=4&author={USER}"):
            logs.append((c["commit"]["author"]["date"], f"{r['name']}: {c['commit']['message'].splitlines()[0]}"))
    except Exception: pass
logs = [trunc(m, 33) for _, m in sorted(logs, reverse=True)[:8]] or ["no recent commits yet"]

langs = {}
for r in repos:
    if r["language"]: langs[r["language"]] = langs.get(r["language"], 0) + 1
langs = sorted(langs.items(), key=lambda x: -x[1])[:8]

kind, is_day, offset = "clear", True, 0
try:
    loc = (user.get("location") or "").split(",")[0].strip()
    geo = json.loads(http("https://geocoding-api.open-meteo.com/v1/search?count=1&name=" + urllib.parse.quote(loc)))["results"][0]
    wx = json.loads(http(f"https://api.open-meteo.com/v1/forecast?latitude={geo['latitude']}&longitude={geo['longitude']}&current=weather_code,is_day&timezone=auto"))
    code = wx["current"]["weather_code"]; is_day = bool(wx["current"]["is_day"]); offset = wx["utc_offset_seconds"]
    kind = "clear" if code <= 1 else "cloud" if code in (2, 3, 45, 48) or 71 <= code <= 77 else "rain"
except Exception as e: print("weather skipped:", e)
now = datetime.now(timezone.utc) + timedelta(seconds=offset)

# ------------------------------------------------------------------ ROOM
def window():
    pane, pane2 = ("#d8d8d8", "#c4c4c4") if is_day else ("#1d1d1d", "#161616")
    s = f'<rect x="60" y="56" width="180" height="150" fill="#0a0a0a"/><clipPath id="win"><rect x="70" y="66" width="160" height="130"/></clipPath>'
    s += f'<rect x="70" y="66" width="160" height="70" fill="{pane}"/><rect x="70" y="136" width="160" height="60" fill="{pane2}"/><g clip-path="url(#win)">'
    cloud = lambda x, y, c: f'<g fill="{c}"><rect x="{x}" y="{y}" width="40" height="10"/><rect x="{x+8}" y="{y-8}" width="24" height="10"/></g>'
    if kind == "clear":
        s += ('<rect x="170" y="78" width="30" height="30" fill="#fff"><animate attributeName="opacity" values="1;.7;1" dur="4s" repeatCount="indefinite"/></rect>' if is_day else
              '<rect x="170" y="78" width="26" height="26" fill="#eee"/><rect x="180" y="74" width="24" height="24" fill="#1d1d1d"/>' +
              "".join(f'<rect x="{x}" y="{y}" width="3" height="3" fill="#fff"><animate attributeName="opacity" values="1;.2;1" dur="{d}s" repeatCount="indefinite"/></rect>' for x, y, d in [(90, 80, 2), (120, 100, 3), (150, 76, 2.5), (210, 120, 3.5)]))
        if is_day: s += f'<g>{cloud(86,96,"#fff")}<animateTransform attributeName="transform" type="translate" values="0 0;40 0;0 0" dur="16s" repeatCount="indefinite"/></g>'
    else:
        c = "#fff" if is_day else "#555"; c2 = "#9a9a9a" if kind == "rain" else c
        s += f'<g>{cloud(84,92,c2)}{cloud(150,110,c2)}<animateTransform attributeName="transform" type="translate" values="0 0;30 0;0 0" dur="14s" repeatCount="indefinite"/></g>'
        if kind == "rain":
            for i in range(12):
                x = 78 + i * 13
                s += f'<rect x="{x}" y="66" width="2" height="8" fill="#6a6a6a"><animateTransform attributeName="transform" type="translate" values="0 0;-6 130" dur="{0.8+(i%4)*.2}s" begin="{i*.13}s" repeatCount="indefinite"/></rect>'
    return s + '</g><rect x="145" y="66" width="10" height="130" fill="#0a0a0a"/><rect x="70" y="131" width="160" height="10" fill="#0a0a0a"/><rect x="46" y="206" width="208" height="10" fill="#555"/>'

def room():
    a = []
    a.append('<rect width="900" height="450" rx="18" fill="#161616"/>')
    a += [f'<rect x="{x}" y="0" width="18" height="312" fill="#1c1c1c"/>' for x in range(0, 900, 40)]
    a.append('<rect y="312" width="900" height="138" fill="#3a3a3a"/><rect y="308" width="900" height="10" fill="#585858"/>')
    a += [f'<rect y="{y}" width="900" height="3" fill="#2c2c2c"/>' for y in (342, 374, 406, 436)]
    a.append(window())
    nm = (user.get("name") or USER).split()[0].upper()[:9]; fs = 38 if len(nm) <= 5 else max(20, int(190 / len(nm)))
    a.append(f'<rect x="372" y="34" width="156" height="52" fill="#ececec" stroke="#0a0a0a" stroke-width="4"/><text x="450" y="{60+fs*0.35:.0f}" text-anchor="middle" font-family="{F}" font-weight="900" font-size="{fs}" fill="#111" letter-spacing="2">{esc(nm)}</text>')
    hm, mm, sm = (now.hour % 12 + now.minute / 60) * 30, now.minute * 6, now.second * 6
    a.append(f'<circle cx="800" cy="70" r="28" fill="#f2f2f2" stroke="#0a0a0a" stroke-width="4"/><line x1="800" y1="70" x2="800" y2="56" stroke="#111" stroke-width="4" transform="rotate({hm:.0f} 800 70)"/><line x1="800" y1="70" x2="800" y2="48" stroke="#111" stroke-width="3" transform="rotate({mm} 800 70)"/><line x1="800" y1="70" x2="800" y2="46" stroke="#777" stroke-width="1.5"><animateTransform attributeName="transform" type="rotate" from="{sm} 800 70" to="{sm+360} 800 70" dur="60s" repeatCount="indefinite"/></line>')
    a.append('<rect x="740" y="176" width="140" height="8" fill="#5a5a5a"/><rect x="740" y="236" width="140" height="8" fill="#5a5a5a"/>')
    shades = ["#bdbdbd", "#8a8a8a", "#f2f2f2", "#6e6e6e", "#a8a8a8", "#d4d4d4", "#9a9a9a", "#e0e0e0"]
    x1 = x2 = 748
    for i, (lang, cnt) in enumerate(langs):
        h = 26 + min(cnt, 8) * 4; wd = 14 + (i * 3) % 7
        if i < 6: a.append(f'<g><title>{esc(lang)}</title><rect x="{x1}" y="{176-h}" width="{wd}" height="{h}" fill="{shades[i]}" stroke="#111" stroke-width="2"/></g>'); x1 += wd + 3
        else: a.append(f'<g><title>{esc(lang)}</title><rect x="{x2}" y="{236-h+10}" width="{wd}" height="{h-10}" fill="{shades[i]}" stroke="#111" stroke-width="2"/></g>'); x2 += wd + 3
    a.append('<polygon points="226,128 290,128 276,92 240,92" fill="#e6e6e6"/><rect x="255" y="128" width="6" height="140" fill="#bbb"/><rect x="238" y="266" width="40" height="6" fill="#999"/><polygon points="226,128 290,128 340,300 176,300" fill="#fff" opacity=".05"><animate attributeName="opacity" values=".03;.09;.03" dur="5s" repeatCount="indefinite"/></polygon>')
    a.append('<rect x="424" y="292" width="84" height="14" fill="#262626"/><rect x="462" y="306" width="6" height="40" fill="#262626"/><rect x="430" y="346" width="90" height="8" fill="#262626"/><rect x="478" y="236" width="14" height="60" fill="#262626"/>')
    a.append('<rect x="340" y="98" width="270" height="156" fill="#2b2b2b" stroke="#0a0a0a" stroke-width="4"/><rect x="352" y="110" width="246" height="132" fill="#090909"/><clipPath id="scr"><rect x="352" y="110" width="246" height="132"/></clipPath>')
    L = "$ git log --oneline", *logs
    L = list(L); n = max(len(L), 8) * 18; T = ""
    for k in range(2):
        for i, t in enumerate(L):
            T += f'<text x="362" y="{128+(k*max(len(L),8)+i)*18}" font-family="{F}" font-size="11" fill="{"#f2f2f2" if i==0 else "#b0b0b0"}">{esc(t)}</text>'
    a.append(f'<g clip-path="url(#scr)"><g>{T}<animateTransform attributeName="transform" type="translate" values="0 0;0 -{n}" dur="{max(10, len(L)*2)}s" repeatCount="indefinite"/></g></g>')
    a.append('<rect x="466" y="254" width="22" height="16" fill="#3a3a3a"/><rect x="448" y="266" width="58" height="6" fill="#2b2b2b"/><rect x="290" y="270" width="440" height="14" fill="#6a6a6a"/><rect x="302" y="284" width="12" height="62" fill="#4a4a4a"/><rect x="706" y="284" width="12" height="62" fill="#4a4a4a"/><rect x="590" y="252" width="20" height="18" fill="#ececec"/><rect x="610" y="256" width="6" height="10" fill="#ececec"/>')
    a.append('<rect x="140" y="236" width="6" height="76" fill="#bdbdbd"/><g fill="#9a9a9a"><rect x="112" y="250" width="30" height="10"/><rect x="144" y="268" width="34" height="10"/><rect x="114" y="286" width="30" height="10"/><rect x="132" y="232" width="22" height="10"/><animateTransform attributeName="transform" type="rotate" values="-1 143 312;1 143 312;-1 143 312" dur="6s" repeatCount="indefinite"/></g><rect x="116" y="312" width="54" height="46" fill="#6a6a6a"/><rect x="112" y="308" width="62" height="8" fill="#808080"/>')
    a.append('<g><rect x="650" y="368" width="92" height="26" fill="#c8c8c8"/><rect x="668" y="368" width="8" height="26" fill="#9a9a9a"/><rect x="692" y="368" width="8" height="26" fill="#9a9a9a"/><rect x="738" y="356" width="32" height="30" fill="#c8c8c8"/><rect x="738" y="348" width="8" height="10" fill="#c8c8c8"/><rect x="762" y="348" width="8" height="10" fill="#c8c8c8"/><rect x="752" y="364" width="12" height="4" fill="#111"/></g><g><rect x="600" y="374" width="56" height="9" fill="#c8c8c8"/><animateTransform attributeName="transform" type="rotate" values="-6 656 378;8 656 378;-6 656 378" dur="2.4s" repeatCount="indefinite"/></g>')
    a.append(f'<text x="790" y="340" font-family="{F}" font-weight="700" font-size="22" fill="#d0d0d0"><animate attributeName="opacity" values="0;1;0" dur="3s" repeatCount="indefinite"/><animateTransform attributeName="transform" type="translate" values="0 8;0 -10;0 8" dur="3s" repeatCount="indefinite"/>Z</text>')
    w("room", f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 450" width="100%" shape-rendering="crispEdges">{"".join(a)}</svg>')

# ------------------------------------------------------------------ ABOUT + AVATAR
def avatar():
    try:
        from PIL import Image, ImageOps
        im = Image.open(io.BytesIO(http(user["avatar_url"] + "&s=200", raw=True))).convert("L")
        im = ImageOps.autocontrast(im).resize((16, 16), Image.LANCZOS)
        lv = ["#141414", "#3a3a3a", "#6a6a6a", "#9a9a9a", "#c8c8c8", "#f2f2f2"]
        return "".join(f'<rect x="{738+c*7}" y="{24+r*7}" width="7.1" height="7.1" fill="{lv[min(5, im.getpixel((c, r))*6//256)]}"/>' for r in range(16) for c in range(16))
    except Exception as e:
        print("avatar fallback:", e)
        face = ["000111111000", "001111111100", "011222222110", "011211112110", "011211112110", "011222222110", "001133331100", "000133331000", "001444444100", "014444444410", "014455554410", "011111111110"]
        pal = {"1": "#6e6e6e", "2": "#d4d4d4", "3": "#e8e8e8", "4": "#3a3a3a", "5": "#9a9a9a"}
        return "".join(f'<rect x="{754+c*7}" y="{34+r*7}" width="7" height="7" fill="{pal[ch]}"/>' for r, row in enumerate(face) for c, ch in enumerate(row) if ch in pal)

def about():
    bio = " ".join((user.get("bio") or "No bio yet.").split()); lines, cur = [], ""
    for word in bio.split():
        if len(cur) + len(word) + 1 > 62: lines.append(cur); cur = word
        else: cur = (cur + " " + word).strip()
    full = lines + [cur]; lines = full[:2]
    if len(full) > 2: lines[1] = lines[1][:60].rstrip(".,… ") + "…"
    meta = f'{user.get("location") or "Earth"} · {user["followers"]} followers · {user["public_repos"]} repositories · ★ {stars} stars'
    t = "".join(f'<text x="34" y="{116+i*22}" font-family="{F}" font-size="15" fill="#c8c8c8">{esc(l)}</text>' for i, l in enumerate(lines))
    w("about", f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 190" width="100%"><rect x="1" y="1" width="898" height="188" rx="14" fill="#141414" stroke="#2c2c2c"/>
<text x="34" y="42" font-family="{F}" font-size="14" letter-spacing="3" fill="#a8a8a8">&gt; ABOUT</text>
<text x="34" y="86" font-family="{F}" font-size="30" font-weight="700" fill="#fff">{esc((user.get("name") or USER))}</text>{t}
<text x="34" y="170" font-family="{F}" font-size="12" fill="#7a7a7a">{esc(meta)}</text>
<rect x="736" y="22" width="116" height="116" fill="#0e0e0e" stroke="#f2f2f2" stroke-width="3"/>{avatar()}</svg>''')

def stats():
    items = [(commits_n, "COMMITS"), (prs_n, "PULL REQS"), (stars, "STARS"), (f"{best}D", "BEST STREAK")]
    s = "".join(f'<text x="{40+i*220}" y="52" font-family="{F}" font-size="44" font-weight="700" fill="#f2f2f2">{v}</text><text x="{40+i*220}" y="78" font-family="{F}" font-size="14" letter-spacing="2" fill="#8a8a8a">{l}</text>' for i, (v, l) in enumerate(items))
    w("stats", f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 100" width="100%"><rect x="1" y="1" width="898" height="98" rx="14" fill="#141414" stroke="#2c2c2c"/>{s}</svg>')

def hdr(n, t):
    w(n, f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 50" width="100%"><text x="6" y="34" font-family="{F}" font-size="26" font-weight="700" fill="#fff" letter-spacing="3">&gt; {t}</text><line x1="{60+len(t)*18}" y1="26" x2="896" y2="26" stroke="#3a3a3a" stroke-dasharray="4 6"/></svg>')

def cards():
    for k in range(4):
        if k >= len(pinned): w(f"p{k+1}", '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 440 112" width="100%"/>'); continue
        p = pinned[k]; seed = int(hashlib.md5(p["name"].encode()).hexdigest()[:8], 16); random.seed(seed)
        g = [[random.random() < .55 for _ in range(4)] for _ in range(7)]
        lang = p.get("language") or "—"; sh = 0x8a + int(hashlib.md5(lang.encode()).hexdigest()[:2], 16) % 0x5c; ld = "#%02x%02x%02x" % (sh, sh, sh)
        px = "".join(f'<rect x="{24+c*9}" y="{22+r*9}" width="9" height="9" fill="{ld}"/>' for r in range(7) for c in range(7) if g[r][c if c < 4 else 6 - c])
        w(f"p{k+1}", f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 440 112" width="100%"><rect x="1" y="1" width="438" height="110" rx="12" fill="#141414" stroke="#2c2c2c"/><rect x="14" y="14" width="84" height="84" rx="8" fill="#232323"/>{px}<text x="116" y="38" font-family="{F}" font-size="15" font-weight="700" fill="#f2f2f2">{esc(trunc(p["name"],26))}</text><text x="116" y="62" font-family="{F}" font-size="12" fill="#8a8a8a">{esc(trunc(p.get("description") or "A project in progress.",42))}</text><text x="116" y="92" font-family="{F}" font-size="12" fill="#bdbdbd">★ {p["stargazers_count"]}</text><circle cx="316" cy="88" r="5" fill="{ld}"/><text x="328" y="92" font-family="{F}" font-size="12" fill="#9a9a9a">{esc(trunc(lang,14))}</text></svg>')

# ------------------------------------------------------------------ CITY
def city():
    cells = {}; mx = max([c for _, c in days] + [1]); active = sum(1 for _, c in days if c)
    if days:
        w0 = (datetime.strptime(days[0][0], "%Y-%m-%d").weekday() + 1) % 7
        for idx, (d, c) in enumerate(days): cells[((idx + w0) // 7, (idx + w0) % 7)] = c
    weeks = max([i for i, _ in cells] + [0]) + 1
    tw, th = 9.6 * 53 / max(weeks, 40), 4.8 * 53 / max(weeks, 40); ox, oy = 330, 78
    def poly(p, c, s="#101010"): return f'<polygon points="{" ".join(f"{x:.1f},{y:.1f}" for x, y in p)}" fill="{c}" stroke="{s}" stroke-width=".4"/>'
    out = []
    for tot in range(0, weeks + 7):
        for i in range(weeks):
            j = tot - i
            if not 0 <= j < 7: continue
            X, Y = ox + (i - j) * tw, oy + (i + j) * th; c = cells.get((i, j), 0); h = 2 if c == 0 else 6 + c / mx * 44
            top = [(X, Y-h), (X+tw, Y+th-h), (X, Y+2*th-h), (X-tw, Y+th-h)]
            if c == 0: out.append(poly(top, "#2e2e2e", "#1a1a1a")); continue
            r = c / mx; tc = "#f2f2f2" if r > .6 else "#c8c8c8" if r > .25 else "#9a9a9a"
            lc, rc = ("#7a7a7a", "#5a5a5a") if r > .25 else ("#5e5e5e", "#444")
            g = poly([(X-tw, Y+th-h), (X, Y+2*th-h), (X, Y+2*th), (X-tw, Y+th)], lc) + poly([(X, Y+2*th-h), (X+tw, Y+th-h), (X+tw, Y+th), (X, Y+2*th)], rc) + poly(top, tc)
            out.append(f'<g>{g}<animate attributeName="opacity" values="1;.78;1" dur="{3+(i%4)}s" repeatCount="indefinite"/></g>' if r > .6 else g)
    w("city", f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 400" width="100%"><defs><linearGradient id="cg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1a1a1a"/><stop offset="1" stop-color="#0c0c0c"/></linearGradient></defs>
<rect x="1" y="1" width="898" height="398" rx="16" fill="url(#cg)" stroke="#2c2c2c"/>
<text x="40" y="60" font-family="{F}" font-size="11" letter-spacing="4" fill="#8a8a8a">CONTRIBUTION CITY</text>
<text x="40" y="112" font-family="{F}" font-size="54" font-weight="700" fill="#fff">{total}</text>
<text x="40" y="138" font-family="{F}" font-size="13" fill="#c8c8c8">contributions in the last year</text>
<text x="40" y="172" font-family="{F}" font-size="12" fill="#a8a8a8">{active} active days</text><text x="40" y="192" font-family="{F}" font-size="12" fill="#a8a8a8">Busiest day: {max([c for _, c in days] + [0])}</text>
<text x="40" y="366" font-family="{F}" font-size="12" fill="#bdbdbd">@{esc(USER)}</text><text x="40" y="384" font-family="{F}" font-size="10" fill="#6a6a6a">updated {now:%Y-%m-%d %H:%M}</text>{"".join(out)}</svg>''')

# ------------------------------------------------------------------ README
SKILLS = "flutter dart openjdk python cplusplus javascript typescript react nextdotjs angular threedotjs nodedotjs express flask django fastapi mongodb mysql postgresql firebase googlecloud docker git github gitlab figma npm android unity blender opencv huggingface langchain googlegemini".split()
def readme():
    block = "<table>\n" + "".join(
        ("<tr>\n" if k % 2 == 0 else "") + f'<td width="50%"><a href="{pinned[k]["html_url"]}"><img src="assets/p{k+1}.svg" alt="{esc(pinned[k]["name"])}"/></a></td>\n' + ("</tr>\n" if k % 2 == 1 or k == len(pinned)-1 else "")
        for k in range(len(pinned))) + "</table>"
    if os.path.exists("README.md"): md = open("README.md", encoding="utf-8").read()
    else:
        ic = "\n  ".join(f'<img src="https://cdn.simpleicons.org/{s}/d4d4d4" height="44" alt="{s}" />&nbsp;&nbsp;' for s in SKILLS)
        bd = lambda t, l, u: f'<a href="{u}"><img src="https://img.shields.io/badge/{t}-1a1a1a?style=for-the-badge&logo={l}&logoColor=white&labelColor=111" alt="{t}"/></a>'
        md = f'''<img src="assets/room.svg" width="100%" alt="room"/>

<p align="center"><sub>The window shows the weather where I live. The monitor scrolls my latest commits; the shelf holds a book for each language I write.</sub></p>

<img src="assets/about.svg" width="100%" alt="about"/>

<img src="assets/stats.svg" width="100%" alt="stats"/>

<img src="assets/h_projects.svg" width="100%" alt="projects"/>

<!--PROJECTS_START-->
<!--PROJECTS_END-->

<img src="assets/h_city.svg" width="100%" alt="city"/>

<img src="assets/city.svg" width="100%" alt="contribution city"/>

<p align="center"><sub>Every building is a day; taller means more contributions.</sub></p>

<img src="assets/h_skills.svg" width="100%" alt="skills"/>

<div align="center">
  {ic}
</div>

<img src="assets/h_contact.svg" width="100%" alt="contact"/>

<div align="center">

{bd("Gmail","gmail","mailto:veerabathirannatrajan@gmail.com")}
{bd("LinkedIn","linkedin","https://www.linkedin.com/in/veera-bathiran/")}
{bd("Instagram","instagram","https://www.instagram.com/_veera.exe/")}
{bd("GitLab","gitlab","https://gitlab.com/veerabathirannatrajan")}

</div>
'''
    md = re.sub(r"<!--PROJECTS_START-->.*?<!--PROJECTS_END-->", lambda m: "<!--PROJECTS_START-->\n" + block + "\n<!--PROJECTS_END-->", md, flags=re.S)
    open("README.md", "w", encoding="utf-8").write(md)

room(); about(); stats(); cards(); city()
for n, t in [("h_projects", "PROJECTS"), ("h_city", "CONTRIBUTION CITY"), ("h_skills", "SKILLS"), ("h_contact", "CONTACT")]: hdr(n, t)
readme()
print(f"ok: {USER} | contributions={total} active={sum(1 for _,c in days if c)} best={best}D commits={commits_n} prs={prs_n} stars={stars} repos={len(repos)} projects={[p['name'] for p in pinned]} langs={langs} weather={kind}/{'day' if is_day else 'night'}")
